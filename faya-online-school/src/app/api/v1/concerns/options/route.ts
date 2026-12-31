// K1: what the report form may offer as "who is it about". The children a
// caller can name follow each caller's own rule — a student names nobody
// (only themselves), a parent names children from getParentChildren (a
// blocked guardian's links give nothing), a staff member names students
// their student access already allows. Nothing here widens what the caller
// can already see.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { getParentChildren } from "@/lib/portal"
import { studentAccess, FAMILY_ROLES } from "@/lib/student-access"
import { welfareAssignmentComplete, welfareWorkPhone } from "@/lib/concern-access"

/** GET /api/v1/concerns/options */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const [assignment, workPhone] = await Promise.all([welfareAssignmentComplete(), welfareWorkPhone()])

    let selfStudentId: string | null = null
    let children: { id: string; fullName: string }[] = []

    if (roles.includes("STUDENT")) {
      const self = await db.student.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      selfStudentId = self?.id ?? null
    } else if (roles.includes("PARENT") && !roles.some((r) => !FAMILY_ROLES.includes(r))) {
      children = (await getParentChildren(g.session.sub)).map((c) => ({ id: c.studentId, fullName: c.fullName }))
    } else if (roles.some((r) => !FAMILY_ROLES.includes(r))) {
      const access = await studentAccess({ sub: g.session.sub, roles }, "students:read")
      const rows = access.all
        ? await db.student.findMany({ where: { status: "ACTIVE" }, orderBy: { fullName: "asc" }, take: 500, select: { id: true, fullName: true } })
        : await db.student.findMany({ where: { id: { in: access.studentIds }, status: "ACTIVE" }, orderBy: { fullName: "asc" }, take: 500, select: { id: true, fullName: true } })
      children = rows.map((s) => ({ id: s.id, fullName: s.fullName }))
    }

    return ok({
      selfStudentId,
      children,
      // The officer questions only make sense when the school named both
      // people — otherwise there is nobody to route a report away from.
      officerNamed: assignment.complete,
      workPhone,
    })
  })
}
