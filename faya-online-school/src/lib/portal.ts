import { db } from "@/lib/prisma"
import { ROLE_PERMISSIONS, hasPermission } from "@/lib/rbac"

/**
 * Portal scoping helpers.
 *
 * Every portal API route resolves "who may see what" through these loaders so
 * the rules stay identical across endpoints:
 *  - a teacher is an Employee linked to a User; their classes are the rooms
 *    where they are homeroom teacher OR teach at least one subject;
 *  - a student's class is their ACTIVE enrollment in the currently active
 *    academic year;
 *  - a parent (guardian user) reaches every student linked to their Guardian
 *    profile, scoped to that student's active class.
 */

export type StudentScope = {
  studentId: string
  schoolId: string
  classRoomId: string | null
  gradeLevelId: string | null
}

export type ChildScope = {
  studentId: string
  fullName: string
  fullNameAr: string | null
  studentNo: string
  classRoomId: string | null
  className: string | null
  classNameAr: string | null
}

/** Active class of a student in the currently active academic year (or null). */
export async function activeClassForStudent(studentId: string) {
  const enrollment = await db.enrollment.findFirst({
    where: {
      studentId,
      status: "ACTIVE",
      classRoom: { academicYear: { isActive: true } },
    },
    orderBy: { enrolledAt: "desc" },
    include: { classRoom: { select: { id: true, name: true, nameAr: true, gradeLevelId: true } } },
  })
  return enrollment?.classRoom ?? null
}

/** Student profile behind a STUDENT session user. */
export async function getStudentScope(userId: string): Promise<StudentScope | null> {
  const student = await db.student.findUnique({
    where: { userId },
    select: { id: true, schoolId: true },
  })
  if (!student) return null
  const classRoom = await activeClassForStudent(student.id)
  return {
    studentId: student.id,
    schoolId: student.schoolId,
    classRoomId: classRoom?.id ?? null,
    gradeLevelId: classRoom?.gradeLevelId ?? null,
  }
}

/** Employee profile behind a TEACHER session user (null when not linked). */
export async function getTeacherEmployee(userId: string) {
  return db.employee.findUnique({
    where: { userId },
    select: { id: true, schoolId: true, fullName: true, fullNameAr: true, isTeacher: true },
  })
}

/** Class room ids a teacher is responsible for (homeroom or subject teacher). */
export async function getTeacherClassRoomIds(employeeId: string): Promise<string[]> {
  const rooms = await db.classRoom.findMany({
    where: {
      OR: [{ homeroomTeacherId: employeeId }, { classSubjects: { some: { teacherId: employeeId } } }],
    },
    select: { id: true },
  })
  return rooms.map((r) => r.id)
}

/** Class-subject rows a teacher teaches (id + labels) for grade entry. */
export async function getTeacherClassSubjects(employeeId: string) {
  return db.classSubject.findMany({
    where: { teacherId: employeeId },
    select: {
      id: true,
      classRoomId: true,
      subject: { select: { id: true, name: true, nameAr: true } },
      classRoom: { select: { id: true, name: true, nameAr: true } },
    },
    orderBy: { id: "asc" },
  })
}

/** Children visible to a PARENT (guardian) session user.
 *
 * S2: this is the main gate. A guardian whose link to a child is blocked
 * (accessBlocked, the "Block access" switch on the student's page) gets
 * NOTHING about that child here — the child simply disappears, with no
 * message about a block. Other children of the same guardian are not
 * affected, and custody (SOLE/JOINT/NONE) is only a note: NONE never blocks.
 */
export async function getParentChildren(userId: string): Promise<ChildScope[]> {
  const guardian = await db.guardian.findUnique({ where: { userId }, select: { id: true } })
  if (!guardian) return []
  const links = await db.studentGuardian.findMany({
    where: { guardianId: guardian.id, accessBlocked: false },
    include: {
      student: {
        select: {
          id: true,
          fullName: true,
          fullNameAr: true,
          studentNo: true,
          currentClass: { select: { id: true, name: true, nameAr: true } },
        },
      },
    },
    orderBy: { isPrimary: "desc" },
  })
  return links.map(({ student }) => ({
    studentId: student.id,
    fullName: student.fullName,
    fullNameAr: student.fullNameAr,
    studentNo: student.studentNo,
    classRoomId: student.currentClass?.id ?? null,
    className: student.currentClass?.name ?? null,
    classNameAr: student.currentClass?.nameAr ?? null,
  }))
}

/** True when `studentId` is one of the parent's children. */
export function isChildOfParent(children: ChildScope[] | string[], studentId: string): boolean {
  const ids = typeof children[0] === "string" ? (children as string[]) : (children as ChildScope[]).map((c) => c.studentId)
  return ids.includes(studentId)
}

/**
 * Message policy (Phase 5): conversations exist only between
 * teacher ↔ parent and teacher ↔ student. `teacherOf` holds the class room
 * ids the teacher is responsible for and `classRoomIds` the class rooms of
 * the student/parent side; the pair is allowed when the teacher actually
 * teaches at least one of those classes. Admins bypass the check.
 */
export type MessagePairContext = {
  senderRoles: string[]
  recipientRoles: string[]
  /** Class rooms taught by the teacher taking part in the conversation. */
  teacherClassRoomIds: string[]
  /** Class rooms of the student (or of one of the parent's children). */
  studentClassRoomIds: string[]
}

export function canMessage(ctx: MessagePairContext): boolean {
  if (ctx.senderRoles.includes("SCHOOL_ADMIN") || ctx.recipientRoles.includes("SCHOOL_ADMIN")) return true
  const teacherSender = ctx.senderRoles.includes("TEACHER")
  const teacherRecipient = ctx.recipientRoles.includes("TEACHER")
  // Exactly one side must be a teacher; the other side must be parent or student.
  if (teacherSender === teacherRecipient) return false
  const otherRoles = teacherSender ? ctx.recipientRoles : ctx.senderRoles
  if (!otherRoles.includes("PARENT") && !otherRoles.includes("STUDENT")) return false
  return ctx.teacherClassRoomIds.some((id) => ctx.studentClassRoomIds.includes(id))
}

/** A submission handed in after the deadline (when a deadline exists). */
export function isLateSubmission(dueDate: Date | null, submittedAt: Date): boolean {
  if (!dueDate) return false
  return submittedAt.getTime() > dueDate.getTime()
}

/** Grade types allowed for manual grade entry. */
export const GRADE_TYPES = ["QUIZ", "TEST", "HOMEWORK", "PARTICIPATION", "PROJECT"] as const
export type GradeType = (typeof GRADE_TYPES)[number]

export function isGradeType(value: string): value is GradeType {
  return (GRADE_TYPES as readonly string[]).includes(value)
}

/** Permission request types a parent may submit. */
export const PERMISSION_REQUEST_TYPES = ["EARLY_PICKUP", "LEAVE", "VISITOR", "OTHER"] as const
export type PermissionRequestType = (typeof PERMISSION_REQUEST_TYPES)[number]

export function isPermissionRequestType(value: string): value is PermissionRequestType {
  return (PERMISSION_REQUEST_TYPES as readonly string[]).includes(value)
}

/** Appointment lifecycle transitions. */
export const APPOINTMENT_STATUS = ["PENDING", "APPROVED", "DECLINED", "RESCHEDULED", "COMPLETED"] as const
export type AppointmentStatus = (typeof APPOINTMENT_STATUS)[number]

/**
 * Canonical admin-family role set for portal API routes (Phase 5).
 * NOTE: this intentionally differs from /portal/page.tsx ADMIN_FAMILY, which
 * routes every staff role to the admin dashboard.
 */
export const PORTAL_ADMIN_ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_MANAGER", "EXAM_OFFICER"] as const
export type PortalAdminRole = (typeof PORTAL_ADMIN_ROLES)[number]

export function isPortalAdminRole(role: string): role is PortalAdminRole {
  return (PORTAL_ADMIN_ROLES as readonly string[]).includes(role)
}

export function hasPortalAdminRole(roles: string[]): boolean {
  return roles.some(isPortalAdminRole)
}

/**
 * Roles allowed to list & decide parent permission requests: exactly the roles
 * holding "students:update" in rbac.ts — mirrors the guard() permission used by
 * PATCH /api/v1/permission-requests/[id]. Derived from rbac.ts so the two stay
 * in sync (currently SUPER_ADMIN, SCHOOL_ADMIN, ADMISSION_OFFICER).
 */
export const PERMISSION_REQUEST_DECIDER_ROLES: string[] = Object.entries(ROLE_PERMISSIONS)
  .filter(([, perms]) => hasPermission(perms === "*" ? ["*"] : perms, "students:update"))
  .map(([role]) => role)

/** Which transitions each actor may perform on an appointment. */
export function allowedAppointmentTransitions(current: string, actor: "TEACHER" | "PARENT" | "ADMIN"): AppointmentStatus[] {
  if (actor === "ADMIN") return ["PENDING", "APPROVED", "DECLINED", "RESCHEDULED", "COMPLETED"].filter((s) => s !== current) as AppointmentStatus[]
  if (actor === "TEACHER") {
    if (current === "PENDING") return ["APPROVED", "DECLINED", "RESCHEDULED"]
    if (current === "RESCHEDULED") return ["APPROVED", "DECLINED"]
    if (current === "APPROVED") return ["COMPLETED"]
    return []
  }
  if (actor === "PARENT") {
    if (current === "RESCHEDULED") return ["APPROVED", "DECLINED"]
    if (current === "PENDING") return []
    return []
  }
  return []
}

/** S6.2: is this guardian (by user id) blocked from this child? A meeting or
 *  a permission request without a child is never blocked by this helper. */
export async function isParentBlockedForStudent(parentUserId: string, studentId: string | null | undefined): Promise<boolean> {
  if (!studentId) return false
  const link = await db.studentGuardian.findFirst({
    where: { studentId, guardian: { userId: parentUserId } },
    select: { accessBlocked: true },
  })
  return link?.accessBlocked ?? false
}
