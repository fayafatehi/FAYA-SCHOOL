// FUT-06 batch 3: HIGH-risk notification trigger.
//
// POST /api/v1/analytics/early-warning/notify
//   Admin-family only (guard grades:read + role check). Computes the
//   admin-scope early-warning rows and fans out in-app notifications for
//   HIGH-risk students (deduped to once per student per 7-day window — see
//   src/lib/early-warning-notify.ts). Idempotent: repeat calls within the
//   window create 0 notifications.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { computeEarlyWarningRows, loadAdminScopeStudents } from "@/lib/early-warning-server"
import { notifyHighRiskStudents, EW_NOTIFY_ROLE_KEYS } from "@/lib/early-warning-notify"

/** POST /api/v1/analytics/early-warning/notify */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    if (!roles.some((r) => EW_NOTIFY_ROLE_KEYS.includes(r))) {
      return fail("FORBIDDEN", "Only the admin family can send early-warning alerts", 403)
    }

    const students = await loadAdminScopeStudents()
    const { rows } = await computeEarlyWarningRows(students)
    const outcome = await notifyHighRiskStudents(rows)

    return ok({
      highRiskCount: rows.filter((r) => r.level === "HIGH").length,
      notifiedStudentNos: outcome.notifiedStudentNos,
      skippedStudentNos: outcome.skippedStudentNos,
      notificationsCreated: outcome.notificationsCreated,
      recipients: outcome.recipients,
    })
  })
}
