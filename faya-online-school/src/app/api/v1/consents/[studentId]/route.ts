// K2: one student's consent state, for the student page. Staff access by the
// STAFF roles only (students:read under the same rule as every student-data
// route): a teacher sees their own classes' students.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { studentAccess } from "@/lib/student-access"
import { CONSENT_KINDS, effectiveChildConsent } from "@/lib/consents"

/** GET /api/v1/consents/[studentId] */
export async function GET(req: Request, ctx: { params: Promise<{ studentId: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    // Family roles get nothing here: a parent reads consents for their own
    // children through /api/v1/consents, a student cannot read consents.
    const { studentId } = await ctx.params
    const access = await studentAccess({ sub: g.session.sub, roles: g.session.roles }, "students:read")
    if (access.all === false && !access.studentIds.includes(studentId)) {
      return fail("NOT_FOUND", "Student not found", 404)
    }

    const student = await db.student.findUnique({
      where: { id: studentId },
      select: { id: true, fullName: true, guardians: { where: { accessBlocked: false }, select: { guardian: { select: { id: true, userId: true, fullName: true } } } } },
    })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const childKinds = CONSENT_KINDS.filter((k) => k.subject === "CHILD")
    const kinds = []
    for (const kind of childKinds) {
      const state = await effectiveChildConsent(student.id, kind.key)
      kinds.push({ key: kind.key, value: state.value, decided: state.decided })
    }
    const guardians = student.guardians.map((l) => ({ guardianId: l.guardian.id, guardianUserId: l.guardian.userId, name: l.guardian.fullName }))

    return ok({ studentId: student.id, studentName: student.fullName, kinds, guardians })
  })
}
