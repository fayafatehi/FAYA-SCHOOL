// Whose student data may this person read?
//
// Every route and page that returns student data asks here, so the rule is the
// same everywhere:
//  - a staff role that holds the permission reads every student, as before;
//  - a student reads their own record;
//  - a parent reads only the children linked to their guardian profile.
// A parent who also works at the school keeps what their staff role allows.
// tests/family-privacy.test.ts asks every GET route for another family's child.
import { db } from "@/lib/prisma"
import { hasPermission, resolveRolePerms } from "@/lib/rbac"
import { getParentChildren } from "@/lib/portal"

/** Roles that give access to a family's own data only. */
export const FAMILY_ROLES: readonly string[] = ["STUDENT", "PARENT"]

type Viewer = { sub: string; roles: string[] }

export type StudentAccess = { all: true } | { all: false; studentIds: string[] }

/** True when one of the person's staff roles holds the permission. */
export function staffHasPermission(roles: string[], permission: string): boolean {
  return hasPermission(resolveRolePerms(roles.filter((r) => !FAMILY_ROLES.includes(r))), permission)
}

/** The students this person may read under `permission`. */
export async function studentAccess(viewer: Viewer, permission: string): Promise<StudentAccess> {
  if (staffHasPermission(viewer.roles, permission)) return { all: true }
  return { all: false, studentIds: await ownStudentIds(viewer) }
}

/** The person's own student record and linked children. */
export async function ownStudentIds(viewer: Viewer): Promise<string[]> {
  const ids = new Set<string>()
  if (viewer.roles.includes("STUDENT")) {
    const self = await db.student.findUnique({ where: { userId: viewer.sub }, select: { id: true } })
    if (self) ids.add(self.id)
  }
  if (viewer.roles.includes("PARENT")) {
    for (const child of await getParentChildren(viewer.sub)) ids.add(child.studentId)
  }
  return [...ids]
}

export function canReadStudent(access: StudentAccess, studentId: string): boolean {
  return access.all || access.studentIds.includes(studentId)
}

/** Prisma filter for a student id column; undefined means no limit. */
export function studentIdFilter(access: StudentAccess): { in: string[] } | undefined {
  return access.all ? undefined : { in: access.studentIds }
}
