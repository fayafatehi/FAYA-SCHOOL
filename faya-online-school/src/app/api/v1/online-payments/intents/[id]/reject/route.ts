// Reject / cancel a payment intent (finance:manage). Works for intents that
// are waiting for finance (AWAITING_CONFIRMATION) or stuck at the external
// gateway (PENDING); completed or already-cancelled intents are rejected with 422.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const REJECTABLE = ["AWAITING_CONFIRMATION", "PENDING"]

/** POST /api/v1/online-payments/intents/[id]/reject — PENDING|AWAITING_CONFIRMATION → CANCELLED. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const { id } = await ctx.params

    const intent = await db.paymentIntent.findUnique({ where: { id }, select: { id: true, status: true } })
    if (!intent) return fail("NOT_FOUND", "Payment intent not found", 404)
    if (!REJECTABLE.includes(intent.status)) {
      return fail("VALIDATION_ERROR", "Only pending or awaiting-confirmation intents can be rejected", 422, { status: intent.status })
    }

    await db.paymentIntent.update({ where: { id: intent.id }, data: { status: "CANCELLED" } })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "PaymentIntent",
      entityId: intent.id,
      meta: { from: intent.status, to: "CANCELLED" },
      ip: getClientIp(req),
    })

    return ok({ id: intent.id, status: "CANCELLED" })
  })
}
