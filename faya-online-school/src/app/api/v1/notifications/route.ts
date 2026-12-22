// Portal notifications: own list (newest first) + unread count.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** GET /api/v1/notifications?unread=1 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const unreadOnly = url.searchParams.get("unread") === "1"

    const where = { userId: g.session.sub, ...(unreadOnly ? { readAt: null } : {}) }

    const [rows, unreadCount] = await Promise.all([
      db.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
      db.notification.count({ where: { userId: g.session.sub, readAt: null } }),
    ])

    return ok({
      unreadCount,
      items: rows.map((n) => ({
        id: n.id,
        title: n.title,
        titleAr: n.titleAr,
        body: n.body,
        bodyAr: n.bodyAr,
        type: n.type,
        link: n.link,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })),
    })
  })
}
