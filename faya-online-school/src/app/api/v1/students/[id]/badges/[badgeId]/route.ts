import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

type Ctx = { params: Promise<{ id: string; badgeId: string }> }

/** DELETE /api/v1/students/[id]/badges/[badgeId] — revoke an award (academic:manage).
 * A wrong award (manual or auto) can always be taken back. */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const { id, badgeId } = await ctx.params

    const award = await db.studentBadge.findUnique({
      where: { studentId_badgeId: { studentId: id, badgeId } },
      select: { id: true, badge: { select: { code: true } } },
    })
    if (!award) return fail("NOT_FOUND", "The student does not hold this badge", 404)

    await db.studentBadge.delete({ where: { id: award.id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "StudentBadge", entityId: award.id, meta: { studentId: id, badge: award.badge.code }, ip: getClientIp(req) })
    return ok({ deleted: true })
  })
}
