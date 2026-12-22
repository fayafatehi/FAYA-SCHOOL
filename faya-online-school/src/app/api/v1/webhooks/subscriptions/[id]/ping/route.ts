import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { pingSubscription } from "@/lib/webhooks"

/** POST /api/v1/webhooks/subscriptions/[id]/ping — force-deliver a test ping. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "webhooks:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const sub = await db.webhookSubscription.findUnique({ where: { id } })
    if (!sub) return fail("NOT_FOUND", "Subscription not found", 404)

    const result = await pingSubscription(id)

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "WebhookSubscription",
      entityId: id,
      meta: { ping: result?.status ?? "FAILED" },
      ip: getClientIp(req),
    })

    return ok({ id, status: result?.status ?? "FAILED" })
  })
}
