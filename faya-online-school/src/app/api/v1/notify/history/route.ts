import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle, parseListParams, listMeta } from "@/lib/api"
import { isChannel } from "@/lib/notify"

const STATUS_VALUES = new Set(["QUEUED", "SENT", "SIMULATED", "FAILED"])

/** GET /api/v1/notify/history — paginated delivery log + per-status summary (notify:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url)
    const channel = url.searchParams.get("channel") ?? undefined
    const status = url.searchParams.get("status") ?? undefined

    const where: Prisma.NotificationDeliveryWhereInput = {}
    if (channel && isChannel(channel)) where.channel = channel
    if (status && STATUS_VALUES.has(status)) where.status = status
    if (p.search) {
      where.OR = [
        { recipient: { contains: p.search } },
        { subject: { contains: p.search } },
        { body: { contains: p.search } },
      ]
    }

    const [rows, total, grouped] = await Promise.all([
      db.notificationDelivery.findMany({
        where,
        include: { user: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
      }),
      db.notificationDelivery.count({ where }),
      db.notificationDelivery.groupBy({ by: ["status"], _count: { _all: true } }),
    ])

    const summary: Record<string, number> = { QUEUED: 0, SENT: 0, SIMULATED: 0, FAILED: 0 }
    for (const row of grouped) summary[row.status] = row._count._all

    return ok({
      items: rows.map((d) => ({
        id: d.id,
        channel: d.channel,
        provider: d.provider,
        recipient: d.recipient,
        templateCode: d.templateCode,
        subject: d.subject,
        body: d.body,
        status: d.status,
        error: d.error,
        attempts: d.attempts,
        sentAt: d.sentAt,
        createdAt: d.createdAt,
        userId: d.userId,
        userName: d.user?.fullName ?? null,
      })),
      meta: listMeta(total, p),
      summary,
    })
  })
}
