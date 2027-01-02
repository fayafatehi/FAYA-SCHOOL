// Which questions of the bank a person may work with. Bank rows hold the right
// answers, so routes ask for exams:manage first and then narrow the rows here.
import type { Prisma } from "@prisma/client"

import type { SessionPayload } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { getTeacherClassSubjects, getTeacherEmployee, hasPortalAdminRole } from "@/lib/portal"

/** Every question for an academic manager or admin; a teacher's own subjects; otherwise null. */
export async function questionScope(session: SessionPayload): Promise<Prisma.QuestionBankWhereInput | null> {
  // U5: the exam officer sees the WHOLE bank (all exams, not only own classes).
  if (session.roles.includes("EXAM_OFFICER") && hasPermission(session.perms, "exams:manage")) return {}
  if (hasPortalAdminRole(session.roles) && hasPermission(session.perms, "exams:manage")) return {}
  if (!session.roles.includes("TEACHER")) return null
  const employee = await getTeacherEmployee(session.sub)
  if (!employee) return null
  const taught = await getTeacherClassSubjects(employee.id)
  return { schoolId: employee.schoolId, subjectId: { in: taught.map((cs) => cs.subject.id) } }
}
