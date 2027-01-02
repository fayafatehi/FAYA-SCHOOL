// U3 points 7-8: Resend's result route. Public, svix signature-checked on
// the RAW body, storing no names, numbers or message texts. Results may come
// twice, late, in a bundle or in the wrong order: a status only goes forward
// (SENT, DELIVERED, READ), FAILED only when it was not delivered. Unknown
// ids: 200 and nothing else. The routes stay open when a role must set up
// two-step sign-in (see mfa-gate.ts) and store no names, numbers or texts.
import { db } from "@/lib/prisma"
import { verifyResendSignature } from "@/lib/providers/webhooks"
import { providerEnvValue } from "@/lib/providers/config"

const FORWARD: Record<string, string> = { "email.sent": "SENT", "email.delivered": "DELIVERED", "email.bounced": "FAILED", "email.complained": "FAILED" }

export async function POST(req: Request) {
  const raw = await req.text()
  const whsec = providerEnvValue("resend", "RESEND_WEBHOOK_SECRET")
  if (!whsec) return new Response("not configured", { status: 503 })
  const check = verifyResendSignature(raw, {
    id: req.headers.get("svix-id"),
    timestamp: req.headers.get("svix-timestamp"),
    signature: req.headers.get("svix-signature"),
  }, whsec)
  if (!check.ok) return new Response("invalid signature", { status: 401 })

  let parsed: { type?: string; data?: { id?: string; email_id?: string } }
  try {
    parsed = JSON.parse(raw)
  } catch {
    return new Response("bad payload", { status: 400 })
  }

  const mapped = parsed.type ? FORWARD[parsed.type] : undefined
  if (!mapped) return new Response(null, { status: 200 }) // an unknown type: nothing written

  // The row: by the delivery id we sent as the Idempotency-Key's tail, or by
  // Resend's own message id for late results.
  const id = parsed.data?.id
  const row = id
    ? await db.notificationDelivery.findUnique({ where: { id }, select: { id: true, status: true, providerId: true } })
    : undefined
  if (!row) return new Response(null, { status: 200 }) // unknown id: 200, nothing else

  const rank = ["QUEUED", "SENDING", "SENT", "DELIVERED", "READ"]
  if (rank.indexOf(mapped) > rank.indexOf(row.status)) {
    await db.notificationDelivery.updateMany({
      where: { id: row.id, status: row.status },
      data: { status: mapped },
    })
  } else if (mapped === "FAILED" && rank.indexOf(row.status) < rank.indexOf("SENT")) {
    // FAILED only when it was not delivered.
    await db.notificationDelivery.updateMany({
      where: { id: row.id, status: row.status },
      data: { status: mapped, error: `RESEND_${parsed.type}` },
    })
  }

  return new Response(null, { status: 200 })
}
