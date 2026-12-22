import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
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
 * Permission gate with portal fallback. PARENT (and SCHOOL_ADMIN/PRINCIPAL)
 * do not hold "lms:read" in rbac.ts, so when the permission check denies but
 * the session is a STUDENT, PARENT or admin-family user we proceed with scoped
 * portal logic; any other denied role receives the guard's response.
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

const createSchema = z.object({
  classRoomId: z.string().min(1).optional(),
  subjectId: z.string().min(1),
  title: z.string().trim().min(1).max(150),
  titleAr: z.string().trim().max(150).optional(),
  description: z.string().trim().max(2000).optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).default("DRAFT"),
})

/** GET /api/v1/courses?classRoomId&status — role-scoped course catalog. */
export async function GET(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "lms:read")
    if (!access.ok) return access.response
    const g: SessionPayload = access.session

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId") ?? undefined
    const status = url.searchParams.get("status") ?? undefined
    const kind = viewerKind(g.roles)

    const filters: Prisma.CourseWhereInput[] = []
    if (classRoomId) filters.push({ classRoomId })
    if (status) filters.push({ status })

    let scopeWhere: Prisma.CourseWhereInput = {}
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const myClassIds = await getTeacherClassRoomIds(employee.id)
      // Own courses in any status, plus published courses of classes taught.
      scopeWhere = {
        OR: [{ teacherId: employee.id }, { status: "PUBLISHED", classRoomId: { in: myClassIds } }],
      }
    } else if (kind === "STUDENT") {
      const scope = await getStudentScope(g.sub)
      scopeWhere = {
        status: "PUBLISHED",
        // Own class courses (when enrolled) plus school-wide (unassigned) ones.
        OR: scope?.classRoomId ? [{ classRoomId: scope.classRoomId }, { classRoomId: null }] : [{ classRoomId: null }],
      }
    } else if (kind === "PARENT") {
      const children = await getParentChildren(g.sub)
      const classIds = [...new Set(children.map((c) => c.classRoomId).filter((v): v is string => !!v))]
      if (classIds.length === 0) return ok({ items: [] })
      scopeWhere = {
        status: "PUBLISHED",
        OR: [{ classRoomId: { in: classIds } }, { classRoomId: null }],
      }
    } else if (kind !== "ADMIN") {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const include: Prisma.CourseInclude = {
      classRoom: { select: { id: true, name: true, nameAr: true } },
      subject: { select: { id: true, name: true, nameAr: true } },
      teacher: { select: { fullName: true } },
      _count: { select: { lessons: true } },
    }

    const rows = await db.course.findMany({
      where: { AND: [scopeWhere, ...filters] },
      include,
      // Course has no createdAt column; newest-first approximated via id
      // (cuid embeds a monotonically increasing timestamp).
      orderBy: { id: "desc" },
    })

    return ok({
      items: rows.map((c) => ({
        id: c.id,
        title: c.title,
        titleAr: c.titleAr,
        description: c.description,
        status: c.status,
        classRoom: c.classRoom ? { id: c.classRoom.id, name: c.classRoom.name, nameAr: c.classRoom.nameAr } : null,
        subject: { id: c.subject.id, name: c.subject.name, nameAr: c.subject.nameAr },
        teacherName: c.teacher?.fullName ?? null,
        lessonCount: c._count.lessons,
      })),
    })
  })
}

/** POST /api/v1/courses — teachers (own class+subject) and admins. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "lms:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const kind = viewerKind(g.session.roles)

    let teacherId: string | null = null
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      if (body.classRoomId) {
        const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId } })
        if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)
        const myClassIds = await getTeacherClassRoomIds(employee.id)
        if (!myClassIds.includes(body.classRoomId)) {
          return fail("FORBIDDEN", "You can only create courses for your own classes", 403)
        }
        const teaches = await db.classSubject.findFirst({
          where: { classRoomId: body.classRoomId, subjectId: body.subjectId, teacherId: employee.id },
        })
        if (!teaches) return fail("FORBIDDEN", "You do not teach this subject in this class", 403)
      } else {
        // School-wide course: the subject must be one the teacher teaches anywhere.
        const teaches = await db.classSubject.findFirst({
          where: { teacherId: employee.id, subjectId: body.subjectId },
        })
        if (!teaches) return fail("FORBIDDEN", "You do not teach this subject", 403)
      }
      teacherId = employee.id
    } else if (kind === "ADMIN") {
      if (body.classRoomId) {
        const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId } })
        if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)
      }
      const subject = await db.subject.findUnique({ where: { id: body.subjectId } })
      if (!subject) return fail("NOT_FOUND", "Subject not found", 404)
    } else {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const course = await db.course.create({
      data: {
        schoolId: school.id,
        classRoomId: body.classRoomId || null,
        subjectId: body.subjectId,
        teacherId,
        title: body.title,
        titleAr: body.titleAr || null,
        description: body.description || null,
        status: body.status,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Course",
      entityId: course.id,
      meta: { classRoomId: body.classRoomId ?? null, subjectId: body.subjectId, status: body.status },
      ip: getClientIp(req),
    })

    return ok({ id: course.id }, 201)
  })
}
