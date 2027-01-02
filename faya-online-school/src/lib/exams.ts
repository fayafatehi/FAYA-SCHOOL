// Shared access helpers for the Phase 6 examination engine.
// The portal fallback mirrors src/app/api/v1/exams/route.ts: PARENT/STUDENT
// sessions do not hold "exams:read"/"exams:manage", so denied permission
// checks fall back to scoped portal logic.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, fail } from "@/lib/api"
import { getTeacherEmployee } from "@/lib/portal"
import type { SessionPayload } from "@/lib/auth/session"

export // U5: the exam officer manages exams too (all exams, not only own classes).
const EXAM_ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_MANAGER", "EXAM_OFFICER"])

export type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

export function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => EXAM_ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/** Permission gate with portal fallback (students/parents/admin-family). */
export async function examPortalAccess(req: Request, permission: string) {
  const g = await guard(req, permission)
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  const roles = s.session.roles
  if (!roles.includes("STUDENT") && !roles.includes("PARENT") && !roles.some((r) => EXAM_ADMIN_ROLES.has(r))) {
    return { ok: false as const, response: g.response }
  }
  return { ok: true as const, session: s.session }
}

/**
 * Manage rights on one exam: admins always; teachers only when they created
 * the exam or currently teach its class-subject.
 */
export async function assertExamManage(
  session: SessionPayload,
  exam: { createdById: string | null; classRoomId: string; subjectId: string }
): Promise<boolean> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return true
  if (kind !== "TEACHER") return false
  if (exam.createdById === session.sub) return true
  const employee = await getTeacherEmployee(session.sub)
  if (!employee) return false
  const teaches = await db.classSubject.findFirst({
    where: { classRoomId: exam.classRoomId, subjectId: exam.subjectId, teacherId: employee.id },
    select: { id: true },
  })
  return !!teaches
}

/** Student profile behind a STUDENT session user, or null. */
export async function studentIdForSession(userId: string): Promise<string | null> {
  const student = await db.student.findUnique({ where: { userId }, select: { id: true } })
  return student?.id ?? null
}
