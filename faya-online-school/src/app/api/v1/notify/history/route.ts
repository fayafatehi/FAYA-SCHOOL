// U2 point 11: the history screen — filter by status, channel and day, the
// counts on top, 500 rows without a slow page. The recipient is masked:
// a phone shows its last three digits, an e-mail its first letter and the
// domain. Error texts carry codes only — never the message, the name, the
// number or the address.
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle, parseListParams, listMeta } from "@/lib/api"
import { isChannel } from "@/lib/notify"
import { OUTBOX_STATUSES } from "@/lib/outbox"
import { maskPhone, maskEmail } from "@/lib/phone"

const STATUS_VALUES = new Set<string>(OUTBOX_STATUSES)
const MAX_PAGE = 500

/** GET /api/v1/notify/history — paginated delivery log + per-status summary (notify:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url, 50)
    const take = Math.min(p.take, MAX_PAGE)
    const channel = url.searchParams.get("channel") ?? undefined
    const status = url.searchParams.get("status") ?? undefined
    const day = url.searchParams.get("day") ?? ""

    const where: Prisma.NotificationDeliveryWhereInput = {}
    if (channel && isChannel(channel)) where.channel = channel
    if (status && STATUS_VALUES.has(status)) where.status = status
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const start = new Date(`${day}T00:00:00`)
      const end = new Date(`${day}T23:59:59.999`)
      where.createdAt = { gte: start, lte: end }
    }

    const [rows, total, grouped] = await Promise.all([
      db.notificationDelivery.findMany({
        where,
        include: { user: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take,
      }),
      db.notificationDelivery.count({ where }),
      db.notificationDelivery.groupBy({ by: ["status"], _count: { _all: true } }),
    ])

    const summary: Record<string, number> = {}
    for (const s of OUTBOX_STATUSES) summary[s] = 0
    for (const row of grouped) summary[row.status] = row._count._all

    return ok({
      items: rows.map((d) => {
        // The masked recipient: a phone → last three digits; an e-mail → the
        // first letter and the domain.
        const masked = d.recipient?.includes("@") ? maskEmail(d.recipient) : maskPhone(d.recipient)
        return {
          id: d.id,
          channel: d.channel,
          provider: d.provider,
          recipientMasked: masked,
          kind: d.kind,
          templateCode: d.templateCode,
          subject: d.subject,
          status: d.status,
          reason: d.reason,
          error: d.error,
          attempts: d.attempts,
          sentAt: d.sentAt,
          createdAt: d.createdAt,
          userName: d.user?.fullName ?? null,
        }
      }),
      meta: listMeta(total, p),
      summary,
    })
  })
}
