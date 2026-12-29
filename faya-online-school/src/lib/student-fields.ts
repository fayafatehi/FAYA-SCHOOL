// S6.1/S6.3: which fields of one student may this person see?
//
// ONE function answers for both the admin page (src/app/admin/students/[id]) and
// the GET students/[id] route, so the two can never drift apart again. It turns
// the old "copy everything and delete a few fields" answer around: every group
// below is granted by name, everything else stays off the answer.
//
// Groups (S6.3):
//  - base            id, student number, names, photo, class, status — the
//                    identity every reader of the student sees;
//  - birth           date of birth and gender — the health officer, a teacher
//                    of the student's class, the child's own family, and the
//                    staff who hold students:update or are the principal or
//                    the academic manager;
//  - details         address, nationality, previous school and previous grade —
//                    only students:update holders, the principal and the
//                    academic manager, plus the child's own family (what the
//                    family got before, notes and leaving fields aside);
//  - notes           the student's notes — only students:update holders, the
//                    principal and the academic manager (never the family, the
//                    teachers or the smaller roles);
//  - leaving         leavingReason, leavingNote, leftAt — the same rule;
//  - guardiansFull   every guardian row — guardians:read holders (staff);
//  - guardianContact the main guardian's name and phone (billing) — staff
//                    whose STAFF role holds finance:read, and a PARENT for
//                    their own child only (S6.4: never because of a PARENT
//                    role on a staff account);
//  - invoices        the same rule as guardianContact;
//  - blockedReason   the block reason — guardians:manage only (S2);
//  - documents       through documentsAccess (documents:manage, the principal,
//                    the family);
//  - enrollments     the class history — the private-details rule.
import { canReadStudent, ownStudentIds, staffHasPermission, studentAccess } from "@/lib/student-access"
import { documentsAccess } from "@/lib/documents-access"

export interface StudentFieldAccess {
  canRead: boolean
  base: boolean
  birth: boolean
  details: boolean
  notes: boolean
  leaving: boolean
  guardiansFull: boolean
  guardianContact: boolean
  invoices: boolean
  /** An invoice still waiting for approval (DRAFT) — finance staff only, never the family. */
  draftInvoices: boolean
  blockedReason: boolean
  documents: boolean
}

export async function studentFieldAccess(viewer: { sub: string; roles: string[] }, studentId: string): Promise<StudentFieldAccess> {
  const access = await studentAccess(viewer, "students:read")
  const canRead = canReadStudent(access, studentId)

  const ownIds = await ownStudentIds(viewer)
  const isOwnChild = ownIds.includes(studentId)
  // A teacher reads a student outside their family only when the teacher's own
  // staff role is the one that scoped the access (S4).
  const teacherScoped = staffHasPermission(viewer.roles, "students:read") && !access.all

  const isPrivileged = staffHasPermission(viewer.roles, "students:update") || viewer.roles.includes("PRINCIPAL") || viewer.roles.includes("ACADEMIC_MANAGER")

  const documents = canRead ? canReadStudent(await documentsAccess(viewer), studentId) : false

  if (!canRead) {
    return { canRead, base: false, birth: false, details: false, notes: false, leaving: false, guardiansFull: false, guardianContact: false, invoices: false, draftInvoices: false, blockedReason: false, documents }
  }

  return {
    canRead,
    base: true,
    birth: isPrivileged || staffHasPermission(viewer.roles, "health:read") || isOwnChild || teacherScoped,
    details: isPrivileged || isOwnChild,
    notes: isPrivileged,
    leaving: isPrivileged,
    guardiansFull: staffHasPermission(viewer.roles, "guardians:read"),
    // S6.4: the staff side decides on STAFF roles only; the family keeps what
    // it had — a PARENT for their own child (a STUDENT never saw it).
    guardianContact: staffHasPermission(viewer.roles, "finance:read") || (isOwnChild && viewer.roles.includes("PARENT")),
    invoices: staffHasPermission(viewer.roles, "finance:read") || isOwnChild,
    draftInvoices: staffHasPermission(viewer.roles, "finance:read"),
    blockedReason: staffHasPermission(viewer.roles, "guardians:manage"),
    documents,
  }
}
