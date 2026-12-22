import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee } from "@/lib/portal"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

/** DELETE /api/v1/grades/[id] — teachers delete only records they entered. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const record = await db.gradeRecord.findUnique({ where: { id } })
    if (!record) return fail("NOT_FOUND", "Grade record not found", 404)

    const isAdmin = g.session.roles.some((r) => ADMIN_ROLES.has(r))
    if (!isAdmin) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      if (record.enteredById !== employee.id) {
        return fail("FORBIDDEN", "You can only delete grade records you entered", 403)
      }
    }

    await db.gradeRecord.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "GradeRecord",
      entityId: id,
      meta: { studentId: record.studentId, classSubjectId: record.classSubjectId, termId: record.termId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
