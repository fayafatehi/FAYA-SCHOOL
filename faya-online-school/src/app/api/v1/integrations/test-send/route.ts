import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { sendChannelMessage } from "@/lib/notify"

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

    // Bilingual test body without a template; console provider SIMULATES.
    const outcome = await sendChannelMessage({
      schoolId: school.id,
      channel: body.channel,
      recipient: body.recipient,
      subject: "FAYA test message — رسالة تجريبية",
      body: "This is a test message from FAYA Online School. If you received it, the channel works. — هذه رسالة تجريبية من مدرسة فايا، إذا وصلتك فالقناة تعمل.",
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "NotificationDelivery",
      entityId: outcome.deliveryId,
      meta: { channel: body.channel, status: outcome.status },
      ip: getClientIp(req),
    })

    return ok(outcome)
  })
}
