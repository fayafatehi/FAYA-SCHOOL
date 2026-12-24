// FUT-06 batch 1: role-scoped early-warning analytics.
//
// GET /api/v1/analytics/early-warning
//   STUDENT      → their own risk row
//   PARENT       → their linked children
//   TEACHER      → students in their classes (homeroom or subject)
//   ADMIN family → all ACTIVE students (capped, best-signal first)
//
// Permission: grades:read (held by TEACHER, PARENT, STUDENT, and the admin
// family). Scoping reuses the portal helpers so a parent can never see
// another family's data and a teacher only sees their own classes. The
// scoring itself is the pure, unit-tested assessStudent().
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { computeEarlyWarningRows, type EarlyWarningStudentRef } from "@/lib/early-warning-server"
import { getTeacherEmployee, getTeacherClassRoomIds, getParentChildren } from "@/lib/portal"

/** Admin-family scope cap: dashboards show the strongest signals first. */
const ADMIN_LIMIT = 200

type StudentRow = EarlyWarningStudentRef

/** GET /api/v1/analytics/early-warning */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const userId = g.session.sub
    const now = new Date()

    // ---------------------------------------------------------- scoping
    let students: StudentRow[]
    if (roles.includes("TEACHER")) {
      const employee = await getTeacherEmployee(userId)
      const classIds = employee ? await getTeacherClassRoomIds(employee.id) : []
      students = classIds.length
        ? await db.student.findMany({
            where: { status: "ACTIVE", enrollments: { some: { classRoomId: { in: classIds }, status: "ACTIVE" } } },
            select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
            orderBy: { studentNo: "asc" },
          })
        : []
    } else if (roles.includes("PARENT") && !roles.includes("STUDENT")) {
      const children = await getParentChildren(userId)
      const ids = children.map((c) => c.studentId)
      students = ids.length
        ? await db.student.findMany({
            where: { id: { in: ids } },
            select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
            orderBy: { studentNo: "asc" },
          })
        : []
    } else if (roles.includes("STUDENT")) {
      const self = await db.student.findUnique({
        where: { userId },
        select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
      })
      students = self ? [self] : []
    } else {
      students = await db.student.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
        orderBy: { studentNo: "asc" },
        take: ADMIN_LIMIT,
      })
    }

    if (students.length === 0) {
      return ok({ role: roles[0] ?? "USER", generatedAt: now.toISOString(), summary: { total: 0, high: 0, medium: 0, low: 0 }, students: [] })
    }

    // Metrics + scoring + summary come from the shared server helper (also
    // used by the admin dashboard panel).
    const { rows, summary } = await computeEarlyWarningRows(students)

    return ok({ role: roles[0] ?? "USER", generatedAt: now.toISOString(), summary, students: rows })
  })
}
