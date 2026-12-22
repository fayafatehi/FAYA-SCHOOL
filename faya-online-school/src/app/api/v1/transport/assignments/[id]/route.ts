import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

/** DELETE /api/v1/transport/assignments/[id] — unassign a student (transport:manage). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const assignment = await db.studentTransport.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)

    await db.studentTransport.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "StudentTransport",
      entityId: id,
      meta: { studentId: assignment.studentId, routeId: assignment.routeId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
