// U3 points 7-9: Meta's result route. Public, signature-checked on the RAW
// body, storing no names, numbers or message texts.
//   - GET: the subscription check answers hub.challenge only when
//     hub.verify_token is right.
//   - POST: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app
//     secret). Wrong: 401 and nothing is written.
//   Results may come twice, late, in a bundle, in the wrong order, or before
//   our own answer was saved. A status only goes forward (SENT, DELIVERED,
//   READ); FAILED only when it was not delivered. An UNKNOWN row is settled
//   by biz_opaque_callback_data. Unknown ids: 200 and nothing else. The
//   AbsenceNotice behind a delivery follows.
//   An inbound message that says only STOP / إيقاف / ايقاف / توقف: a NO for
//   the WhatsApp consent of every guardian with that phone, as a new
//   ConsentAnswer with channel WHATSAPP. Any other answer is not stored.
import { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { verifyMetaSignature } from "@/lib/providers/webhooks"
import { providerEnvValue } from "@/lib/providers/config"
import { phonesMatch } from "@/lib/phone"

const FORWARD: Record<string, string> = { sent: "SENT", delivered: "DELIVERED", read: "READ", failed: "FAILED", deleted: "FAILED" }

/** GET: Meta's subscription verification. */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const mode = url.searchParams.get("hub.mode")
  const token = url.searchParams.get("hub.verify_token")
  const challenge = url.searchParams.get("hub.challenge")
  const expected = providerEnvValue("meta", "WHATSAPP_VERIFY_TOKEN")
  if (mode === "subscribe" && token && expected && token === expected && challenge) {
    return new Response(challenge, { status: 200 })
  }
  return new Response("forbidden", { status: 403 })
}

interface MetaStatusEntry {
  id: string
  status: string
  biz_opaque_callback_data?: string
  errors?: { code?: number; message?: string }[]
}

interface MetaInboundEntry {
  from?: string
  text?: { body?: string }
}

export async function POST(req: Request) {
  const raw = await req.text()
  const appSecret = providerEnvValue("meta", "WHATSAPP_APP_SECRET")
  if (!appSecret) return new Response("not configured", { status: 503 })
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), appSecret)) {
    return new Response("invalid signature", { status: 401 })
  }

  let parsed: {
    entry?: { changes?: { value?: { statuses?: MetaStatusEntry[]; messages?: MetaInboundEntry[] } }[] }[]
  }
  try {
    parsed = JSON.parse(raw)
  } catch {
    return new Response("bad payload", { status: 400 })
  }

  for (const entry of parsed.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {}

      // The inbound messages: only the STOP words are stored — as a NO for
      // the WhatsApp consent of every guardian with that phone. Any other
      // answer is not stored. Nothing else of the message is kept.
      for (const msg of value.messages ?? []) {
        const text = (msg.text?.body ?? "").trim().toLowerCase()
        if (["stop", "إيقاف", "ايقاف", "توقف"].includes(text)) {
          const guardians = await db.guardian.findMany({ select: { id: true, phone: true } })
          const school = await db.school.findFirst({ select: { id: true } })
          const matches = guardians.filter((g) => phonesMatch(g.phone, msg.from))
          if (school && matches.length > 0) {
            await db.consentAnswer.createMany({
              data: matches.map((g) => ({
                schoolId: school.id,
                kind: "WHATSAPP",
                subjectKind: "GUARDIAN",
                guardianId: g.id,
                value: "NO",
                textVersion: 1,
              })),
            })
          }
        }
      }

      // The status results: forward-only, settled by biz_opaque_callback_data.
      for (const s of value.statuses ?? []) {
        const mapped = FORWARD[s.status]
        if (!mapped) continue // an unknown status: 200, nothing written
        // The row: by the delivery id we sent in biz_opaque_callback_data, or
        // (late results) by Meta's own message id.
        const id = s.biz_opaque_callback_data?.trim()
        const row = id
          ? await db.notificationDelivery.findUnique({ where: { id }, select: { id: true, status: true, providerId: true } })
          : await db.notificationDelivery.findFirst({ where: { providerId: s.id }, select: { id: true, status: true, providerId: true } })
        if (!row) continue // an unknown id: 200 and nothing else

        const rank = ["QUEUED", "SENDING", "SENT", "DELIVERED", "READ"]
        const current = row.status
        // A status only goes forward; FAILED only when it was not delivered
        // (never after SENT/DELIVERED). UNKNOWN settles by anything.
        if (mapped === "FAILED") {
          if (rank.indexOf(current) >= rank.indexOf("SENT")) continue
        } else if (rank.indexOf(mapped) <= rank.indexOf(current)) {
          continue
        }

        const errorMessage = s.errors?.[0]?.message ?? null
        // Errors carry a code only — the webhook text is never stored whole.
        const errorCode = s.errors?.[0]?.code ? String(s.errors[0].code) : null
        await db.notificationDelivery.updateMany({
          where: { id: row.id, status: current },
          data: { status: mapped, ...(row.providerId ? {} : { providerId: s.id }), ...(mapped === "FAILED" ? { error: errorCode ?? "META_FAILED" } : {}) },
        })
        void errorMessage

        // The AbsenceNotice behind the delivery follows.
        const { followAbsenceNotice } = await import("@/lib/outbox")
        await followAbsenceNotice(row.id, mapped as never, null)
      }
    }
  }

  return NextResponse.json({ ok: true })
}
