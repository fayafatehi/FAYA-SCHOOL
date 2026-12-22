import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle, parseListParams, listMeta } from "@/lib/api"

/** GET /api/v1/webhooks/deliveries — paginated delivery log, newest first. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "webhooks:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url, 20)
    const subscriptionId = url.searchParams.get("subscriptionId") ?? ""
    const status = url.searchParams.get("status") ?? ""
    const event = url.searchParams.get("event") ?? ""

    const where = {
      subscriptionId: subscriptionId || undefined,
      status: status || undefined,
      event: event || undefined,
    }

    const [total, rows] = await Promise.all([
      db.webhookDelivery.count({ where }),
      db.webhookDelivery.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: { subscription: { select: { name: true, url: true } } },
      }),
    ])

    return ok({
      meta: listMeta(total, p),
      items: rows.map((d) => ({
        id: d.id,
        event: d.event,
        payload: d.payload,
        status: d.status,
        attempts: d.attempts,
        responseStatus: d.responseStatus,
        lastError: d.lastError,
        deliveredAt: d.deliveredAt,
        createdAt: d.createdAt,
        subscription: d.subscription,
      })),
    })
  })
}
