// Mark one of my notifications as read.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"

/** PATCH /api/v1/notifications/[id]/read */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const { id } = await ctx.params

    const notification = await db.notification.findUnique({ where: { id } })
    if (!notification) return fail("NOT_FOUND", "Notification not found", 404)
    if (notification.userId !== g.session.sub) {
      return fail("FORBIDDEN", "You can only update your own notifications", 403)
    }

    const updated = await db.notification.update({ where: { id }, data: { readAt: new Date() } })

    return ok({ id: updated.id, readAt: updated.readAt })
  })
}
