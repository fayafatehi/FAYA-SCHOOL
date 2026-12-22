import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import {
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
  isChildOfParent,
} from "@/lib/portal"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/**
 * Permission gate with portal fallback: PARENT does not hold "exams:read" in
 * rbac.ts, so a denied permission check falls back to scoped portal logic for
 * STUDENT/PARENT/admin-family sessions; everyone else gets the guard denial.
 */
async function portalAccess(req: Request, permission: string) {
  const g = await guard(req, permission)
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  const roles = s.session.roles
  if (!roles.includes("STUDENT") && !roles.includes("PARENT") && !roles.some((r) => ADMIN_ROLES.has(r))) {
    return { ok: false as const, response: g.response }
  }
  return { ok: true as const, session: s.session }
}

/** GET /api/v1/exams?termId?&classRoomId?&studentId? — role-scoped exam schedule. */
export async function GET(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "exams:read")
    if (!access.ok) return access.response
    const session: SessionPayload = access.session
    const viewer = viewerKind(session.roles)

    const url = new URL(req.url)
    const termId = url.searchParams.get("termId")
    const classRoomId = url.searchParams.get("classRoomId")
    const studentId = url.searchParams.get("studentId")

    const where: {
      termId?: string
      classRoomId?: string
      classRoomIdIn?: { in: string[] }
      statusIn?: { in: string[] }
    } = {}
    const scoped = where as Record<string, unknown>

    if (termId) scoped.termId = termId
    if (classRoomId) scoped.classRoomId = classRoomId

    if (viewer === "ADMIN") {
      // admins see everything (filters above still apply)
    } else if (viewer === "TEACHER") {
      const employee = await getTeacherEmployee(session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const myClasses = await getTeacherClassRoomIds(employee.id)
      if (myClasses.length === 0) return ok({ items: [] })
      scoped.OR = [{ classRoomId: { in: myClasses } }]
    } else if (viewer === "STUDENT") {
      const scope = await getStudentScope(session.sub)
      if (!scope || !scope.classRoomId) return ok({ items: [] })
      scoped.classRoomId = scope.classRoomId
      scoped.status = { in: ["SCHEDULED", "PUBLISHED"] }
    } else if (viewer === "PARENT") {
      const children = await getParentChildren(session.sub)
      if (studentId) {
        if (!isChildOfParent(children, studentId)) return fail("FORBIDDEN", "Not your child", 403)
        const child = children.find((c) => c.studentId === studentId)
        if (!child?.classRoomId) return ok({ items: [] })
        scoped.classRoomId = child.classRoomId
      } else {
        const classIds = children.map((c) => c.classRoomId).filter((id): id is string => Boolean(id))
        if (classIds.length === 0) return ok({ items: [] })
        scoped.classRoomId = { in: classIds }
      }
      scoped.status = { in: ["SCHEDULED", "PUBLISHED"] }
    } else {
      return fail("FORBIDDEN", "Not allowed", 403)
    }

    const exams = await db.exam.findMany({
      where: scoped as never,
      include: {
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { name: true, nameAr: true } },
      },
      orderBy: { examDate: "asc" },
      take: 100,
    })

    return ok({
      items: exams.map((e) => ({
        id: e.id,
        title: e.title,
        titleAr: e.titleAr,
        type: e.type,
        examDate: e.examDate,
        durationMin: e.durationMin,
        totalScore: e.totalScore,
        status: e.status,
        classRoom: { id: e.classRoom.id, name: e.classRoom.name, nameAr: e.classRoom.nameAr },
        subject: { name: e.subject.name, nameAr: e.subject.nameAr },
      })),
    })
  })
}
