// FUT-06 batch 1: role-scoped early-warning analytics.
//
// GET /api/v1/analytics/early-warning
//   TEACHER         → students in their classes (homeroom or subject)
//   ADMIN family    → all ACTIVE students, strongest signal first
//   STUDENT, PARENT → 403. Risk levels and scores are for staff. Families get
//                     helpful next steps from /api/v1/assistant/study-coach.
//
// Permission: grades:read, plus a staff role. A teacher only sees their own
// classes. The scoring itself is the pure, unit-tested assessStudent().
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { computeEarlyWarningRows, loadEarlyWarningStudents } from "@/lib/early-warning-server"
import { hasPortalAdminRole } from "@/lib/portal"

/** GET /api/v1/analytics/early-warning */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const userId = g.session.sub
    const now = new Date()

    // ---------------------------------------------------------- scoping
    // S6.5: one function for the route and the dashboard — a teacher sees
    // their classes only; the admin family sees the school. The staff check
    // stays here: STUDENT and PARENT hold grades:read but are refused, as
    // before.
    if (!roles.includes("TEACHER") && !hasPortalAdminRole(roles)) {
      return fail("FORBIDDEN", "Early warnings are for staff", 403)
    }
    const students = await loadEarlyWarningStudents({ sub: userId, roles })

    if (students.length === 0) {
      return ok({ role: roles[0] ?? "USER", generatedAt: now.toISOString(), summary: { total: 0, high: 0, medium: 0, low: 0 }, students: [] })
    }

    // Metrics + scoring + summary come from the shared server helper (also
    // used by the admin dashboard panel).
    const { rows, summary } = await computeEarlyWarningRows(students)

    return ok({ role: roles[0] ?? "USER", generatedAt: now.toISOString(), summary, students: rows })
  })
}
