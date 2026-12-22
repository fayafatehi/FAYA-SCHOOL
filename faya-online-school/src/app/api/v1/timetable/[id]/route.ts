import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

/** DELETE /api/v1/timetable/[id] — remove a slot (timetable:manage). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "timetable:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const slot = await db.timetableSlot.findUnique({ where: { id } })
    if (!slot) return fail("NOT_FOUND", "Slot not found", 404)

    await db.timetableSlot.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "TimetableSlot",
      entityId: id,
      meta: { classRoomId: slot.classRoomId, dayOfWeek: slot.dayOfWeek },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
