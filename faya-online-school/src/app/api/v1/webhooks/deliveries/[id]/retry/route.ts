import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { retryDelivery } from "@/lib/webhooks"

/** POST /api/v1/webhooks/deliveries/[id]/retry — re-post a FAILED delivery. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "webhooks:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const delivery = await db.webhookDelivery.findUnique({ where: { id } })
    if (!delivery) return fail("NOT_FOUND", "Delivery not found", 404)
    if (delivery.status !== "FAILED") {
      return fail("VALIDATION_ERROR", "Only failed deliveries can be retried", 422)
    }

    const result = await retryDelivery(id)
    if (!result) return fail("NOT_FOUND", "Delivery not found", 404)

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "WebhookDelivery",
      entityId: id,
      meta: { to: result.status },
      ip: getClientIp(req),
    })

    return ok({ id, status: result.status, responseStatus: result.responseStatus })
  })
}
