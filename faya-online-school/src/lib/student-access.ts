// Whose student data may this person read?
//
// Every route and page that returns student data asks here, so the rule is the
// same everywhere:
//  - a staff role that holds the permission reads every student, as before —
//    EXCEPT (S4) when the ONLY staff role holding that permission is TEACHER:
//    a teacher then reads the students of their own classes (homeroom or a
//    subject they teach, in the class now or with an ACTIVE enrolment there);
//  - a student reads their own record;
//  - a parent reads only the children linked to their guardian profile.
// A parent who also works at the school keeps what their staff role allows.
// tests/family-privacy.test.ts asks every GET route for another family's child.
import { db } from "@/lib/prisma"
import { hasPermission, resolveRolePerms } from "@/lib/rbac"
import { getTeacherClassRoomIds, getParentChildren } from "@/lib/portal"

/** Roles that give access to a family's own data only. */
export const FAMILY_ROLES: readonly string[] = ["STUDENT", "PARENT"]

type Viewer = { sub: string; roles: string[] }

export type StudentAccess = { all: true } | { all: false; studentIds: string[] }

/** True when one of the person's staff roles holds the permission. */
export function staffHasPermission(roles: string[], permission: string): boolean {
  return hasPermission(resolveRolePerms(roles.filter((r) => !FAMILY_ROLES.includes(r))), permission)
}

/** The students of the classes this teacher is responsible for: homeroom or a
 *  subject they teach; the student is in the class now (current class) or has
 *  an ACTIVE enrolment there. */
async function teacherStudentIds(userId: string): Promise<string[]> {
  const employee = await db.employee.findUnique({ where: { userId }, select: { id: true } })
  if (!employee) return []
  const classIds = await getTeacherClassRoomIds(employee.id)
  if (classIds.length === 0) return []
  const students = await db.student.findMany({
    where: {
      OR: [{ currentClassRoomId: { in: classIds } }, { enrollments: { some: { classRoomId: { in: classIds }, status: "ACTIVE" } } }],
    },
    select: { id: true },
  })
  return students.map((s) => s.id)
}

/** The students this person may read under `permission`. */
export async function studentAccess(viewer: Viewer, permission: string): Promise<StudentAccess> {
  if (staffHasPermission(viewer.roles, permission)) {
    // S4: whose staff roles hold the permission? When TEACHER is the only
    // one, the teacher sees only their own classes. Any other staff role with
    // the same permission (accountant, admission officer, school
    // administrator, …) counts as before and reads everything.
    const staffRoles = viewer.roles.filter((r) => !FAMILY_ROLES.includes(r))
    const holders = staffRoles.filter((r) => hasPermission(resolveRolePerms([r]), permission))
    if (holders.length === 1 && holders[0] === "TEACHER") {
      const ids = new Set(await teacherStudentIds(viewer.sub))
      for (const id of await ownStudentIds(viewer)) ids.add(id)
      return { all: false, studentIds: [...ids] }
    }
    return { all: true }
  }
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
