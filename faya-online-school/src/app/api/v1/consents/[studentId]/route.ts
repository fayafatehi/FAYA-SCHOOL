// K2: one student's consent state, for the student page. Staff access by the
// STAFF roles only (students:read under the same rule as every student-data
// route): a teacher sees their own classes' students.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { consentsScope } from "@/lib/consents"
import { CONSENT_KINDS, effectiveChildConsent } from "@/lib/consents"

/** GET /api/v1/consents/[studentId] */
export async function GET(req: Request, ctx: { params: Promise<{ studentId: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    // L1.5: the scope decides (see src/lib/consents.ts). REFUSED answers
    // 404 like an unknown id; FAMILY and OWN_PUPILS are checked against the
    // requested child; SELF only ever sees their own state.
    const { studentId } = await ctx.params
    const scope = await consentsScope({ sub: g.session.sub, roles: g.session.roles })
    if (scope.scope === "REFUSED") {
      return fail("NOT_FOUND", "Student not found", 404)
    }
    if (scope.scope === "FAMILY" && !(scope.studentIds as string[]).includes(studentId)) {
      return fail("NOT_FOUND", "Student not found", 404)
    }
    if (scope.scope === "SELF" && !(scope.studentIds as string[]).includes(studentId)) {
      return fail("NOT_FOUND", "Student not found", 404)
    }
    if (scope.scope === "OWN_PUPILS" && scope.studentIds !== "all" && !(scope.studentIds as string[]).includes(studentId)) {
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
      kinds.push({ key: kind.key, titleEn: kind.titleEn, titleAr: kind.titleAr, value: state.value, decided: state.decided })
    }
    // L1.5: the SELF view carries no names or user ids of guardians.
    const showGuardians = scope.scope === "ALL" || scope.scope === "OWN_PUPILS"
    const guardians = showGuardians
      ? student.guardians.map((l) => ({ guardianId: l.guardian.id, guardianUserId: l.guardian.userId, name: l.guardian.fullName }))
      : []

    // Every kind can be answered on paper, the guardian's own too (WhatsApp):
    // a guardian without an account has no other way to answer.
    const paperKinds = scope.scope === "ALL" ? CONSENT_KINDS.map((k) => ({ key: k.key, titleEn: k.titleEn, titleAr: k.titleAr })) : []

    return ok({ studentId: student.id, studentName: student.fullName, kinds, guardians, paperKinds })
  })
}
