import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { sendChannelMessage } from "@/lib/notify"
import { schoolDayOf } from "@/lib/outbox"
import { gateWhatsappRecipients } from "@/lib/consents"

const postSchema = z.object({
  channel: z.enum(["EMAIL", "SMS", "WHATSAPP", "PUSH"]),
  recipient: z.string().trim().min(3).max(200),
})

/** POST /api/v1/integrations/test-send — one-off channel check (integrations:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "integrations:manage")
    if (isGuardFailure(g)) return g.response

    const body = postSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    // K2: a WhatsApp test send to a guardian goes only to a guardian who
    // said yes. The recipient is a phone number — find the guardian behind it.
    let whatsappGuardianId: string | null = null
    if (body.channel === "WHATSAPP") {
      const guardian = await db.guardian.findFirst({ where: { phone: body.recipient.trim() }, select: { id: true, userId: true } })
      whatsappGuardianId = guardian?.id ?? null
      if (!guardian) {
        return fail("FORBIDDEN", "That WhatsApp recipient is not the phone number of a guardian — the channel test cannot include them", 403)
      }
      const gate = await gateWhatsappRecipients([{ userId: guardian.userId, guardianId: guardian.id, phone: body.recipient }])
      if (gate.allowed.length === 0) {
        return fail("FORBIDDEN", "This guardian has not agreed to WhatsApp messages — not answered counts as no", 403)
      }
    }

    // U2: a test message is a QUEUED row like any other (kind TEST); the
    // sender does the rest. The dedupe key carries the day, so pressing the
    // test button twice sends twice only on two days.
    const dedupeKey = `TEST:${g.session.sub}:${body.channel}:${body.recipient}:${schoolDayOf()}`
    const outcome = await sendChannelMessage({
      schoolId: school.id,
      channel: body.channel,
      recipient: body.recipient,
      subject: "FAYA test message — رسالة تجريبية",
      body: "This is a test message from FAYA Online School. If you received it, the channel works. — هذه رسالة تجريبية من مدرسة فايا، إذا وصلتك فالقناة تعمل.",
      dedupeKey,
      kind: "TEST",
      sourceId: whatsappGuardianId,
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "NotificationDelivery",
      entityId: null,
      meta: { channel: body.channel, status: outcome.status },
      ip: getClientIp(req),
    })

    return ok({ ...outcome, note: "queued — the sender sends it right after" })
  })
}
