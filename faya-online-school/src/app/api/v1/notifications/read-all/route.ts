// Mark all of my notifications as read in one shot.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** PATCH /api/v1/notifications/read-all */
export async function PATCH(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const result = await db.notification.updateMany({
      where: { userId: g.session.sub, readAt: null },
      data: { readAt: new Date() },
    })

    return ok({ updated: result.count })
  })
}
