import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherClassRoomIds } from "@/lib/portal"

type Ctx = { params: Promise<{ id: string; badgeId: string }> }

/** DELETE /api/v1/students/[id]/badges/[badgeId] — take a badge back. Who may:
 * hasPortalAdminRole, and a teacher whose classes include the student's
 * CURRENT class. The row STAYS — with who took it back and when — so a sync
 * never re-awards it automatically; giving it again by hand revives it. */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id, badgeId } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true, currentClassRoomId: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    // Same rule as giving: portal admins and teachers of the current class.
    let mayRevoke = hasPortalAdminRole(g.session.roles)
    if (!mayRevoke && g.session.roles.includes("TEACHER")) {
      const employee = await db.employee.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      if (employee && student.currentClassRoomId) {
        const mine = await getTeacherClassRoomIds(employee.id)
        mayRevoke = mine.includes(student.currentClassRoomId)
      }
    }
    if (!mayRevoke) return fail("FORBIDDEN", "You can only take back badges of students of your own classes", 403)

    const award = await db.studentBadge.findUnique({
      where: { studentId_badgeId: { studentId: id, badgeId } },
      select: { id: true, revokedAt: true, badge: { select: { code: true } } },
    })
    if (!award) return fail("NOT_FOUND", "The student does not hold this badge", 404)
    if (award.revokedAt) return fail("VALIDATION_ERROR", "This badge is already taken back", 422)

    const updated = await db.studentBadge.update({
      where: { id: award.id },
      data: { revokedAt: new Date(), revokedById: g.session.sub },
      select: { id: true, revokedAt: true },
    })
    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "StudentBadge",
      entityId: award.id,
      meta: { studentId: id, badge: award.badge.code, revoked: true },
      ip: getClientIp(req),
    })
    return ok({ revoked: true, revokedAt: updated.revokedAt })
  })
}
