// S4c: who may read student documents?
// Only staff holding documents:manage (school administrator, admission
// officer, super administrator), the principal, and the child's own family.
// Not teachers, not the librarian, not other staff who merely hold
// students:read. The upload/delete routes stay behind documents:manage.
import { canReadStudent, studentAccess, staffHasPermission } from "@/lib/student-access"

export { canReadStudent }

/**
 * Returns { all: true } when the viewer may read every document, else the
 * family-only scope to test the document's studentId against.
 */
export async function documentsAccess(
  viewer: { sub: string; roles: string[] }
): Promise<{ all: true } | { all: false; studentIds: string[] }> {
  if (staffHasPermission(viewer.roles, "documents:manage")) return { all: true }
  if (viewer.roles.includes("PRINCIPAL")) return { all: true }
  return studentAccess(viewer, "documents:manage")
}
