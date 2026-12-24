// Who may schedule, change or cancel a live class: the course's own teacher,
// or the admin family. Holding live:manage alone is not enough.
import type { SessionPayload } from "@/lib/auth/session"
import { getTeacherEmployee, hasPortalAdminRole } from "@/lib/portal"

export async function canManageLiveClass(session: SessionPayload, course: { teacherId: string | null }): Promise<boolean> {
  if (hasPortalAdminRole(session.roles)) return true
  const employee = await getTeacherEmployee(session.sub)
  return !!employee && course.teacherId === employee.id
}
