// Shared grading access for assignment submissions — used by the class
// roster route and the protected file download, so both enforce exactly the
// same rules: "assignments:grade" for teachers, admin-family fallback, and
// teachers restricted to classes they actually teach.
import type { NextResponse } from "next/server"

import { guard, isGuardFailure, fail } from "@/lib/api"
import { PORTAL_ADMIN_ROLES, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set<string>(PORTAL_ADMIN_ROLES)

export type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

export function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/**
 * "assignments:grade" is held by TEACHER only; admin-family roles reach the
 * same endpoint through a session-only fallback (they grade nothing themselves
 * but may inspect any class). Everyone else gets the guard response.
 */
export async function graderAccess(req: Request) {
  const g = await guard(req, "assignments:grade")
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  if (!s.session.roles.some((r) => ADMIN_ROLES.has(r))) return { ok: false as const, response: g.response }
  return { ok: true as const, session: s.session }
}

/** Teachers may grade only classes they teach (homeroom or classSubjects). */
export async function assertCanGradeClass(session: SessionPayload, classRoomId: string): Promise<NextResponse | null> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return null
  if (kind === "TEACHER") {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
    const classIds = await getTeacherClassRoomIds(employee.id)
    if (!classIds.includes(classRoomId)) {
      return fail("FORBIDDEN", "You can only work with assignments in your own classes", 403)
    }
    return null
  }
  return fail("FORBIDDEN", "Insufficient permissions", 403)
}
