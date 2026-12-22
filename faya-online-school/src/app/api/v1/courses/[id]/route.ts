import { z } from "zod"
import type { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  PORTAL_ADMIN_ROLES,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
} from "@/lib/portal"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set<string>(PORTAL_ADMIN_ROLES)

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

/** Teachers manage only courses they authored; admins manage any. */
async function assertCanManage(session: SessionPayload, course: { teacherId: string | null }): Promise<NextResponse | null> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return null
  if (kind === "TEACHER") {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
    if (course.teacherId !== employee.id) {
      return fail("FORBIDDEN", "You can only manage your own courses", 403)
    }
    return null
  }
  return fail("FORBIDDEN", "Insufficient permissions", 403)
}

/** Re-validate teacher scoping when class/subject changes on a course. */
async function assertTeacherTeaches(
  session: SessionPayload,
  classRoomId: string | null,
  subjectId: string,
): Promise<NextResponse | null> {
  const kind = viewerKind(session.roles)
  if (kind !== "TEACHER") return null
  const employee = await getTeacherEmployee(session.sub)
  if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
  if (classRoomId) {
    const myClassIds = await getTeacherClassRoomIds(employee.id)
    if (!myClassIds.includes(classRoomId)) {
      return fail("FORBIDDEN", "You can only manage courses for your own classes", 403)
    }
    const teaches = await db.classSubject.findFirst({
      where: { classRoomId, subjectId, teacherId: employee.id },
    })
    if (!teaches) return fail("FORBIDDEN", "You do not teach this subject in this class", 403)
  } else {
    const teaches = await db.classSubject.findFirst({
      where: { teacherId: employee.id, subjectId },
    })
    if (!teaches) return fail("FORBIDDEN", "You do not teach this subject", 403)
  }
  return null
}

const patchSchema = z.object({
  classRoomId: z.string().min(1).nullable().optional(),
  subjectId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(150).optional(),
  titleAr: z.string().trim().max(150).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
})

/** GET /api/v1/courses/[id] — detail with lessons in orderIndex order. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const access = await portalAccess(req, "lms:read")
    if (!access.ok) return access.response
    const g: SessionPayload = access.session
    const { id } = await ctx.params

    const course = await db.course.findUnique({
      where: { id },
      include: {
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { id: true, name: true, nameAr: true } },
        teacher: { select: { fullName: true } },
        lessons: {
          orderBy: { orderIndex: "asc" },
          select: { id: true, title: true, titleAr: true, content: true, videoUrl: true, materialUrl: true, orderIndex: true },
        },
      },
    })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)

    const kind = viewerKind(g.roles)
    if (kind === "ADMIN") {
      // Any course.
    } else if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.sub)
      const own = !!employee && course.teacherId === employee.id
      if (!own) {
        const myClassIds = employee ? await getTeacherClassRoomIds(employee.id) : []
        const visible = course.status === "PUBLISHED" && (course.classRoomId === null || myClassIds.includes(course.classRoomId))
        if (!visible) return fail("NOT_FOUND", "Course not found", 404)
      }
    } else if (kind === "STUDENT") {
      const scope = await getStudentScope(g.sub)
      const visible =
        course.status === "PUBLISHED" && (course.classRoomId === null || course.classRoomId === scope?.classRoomId)
      if (!visible) return fail("NOT_FOUND", "Course not found", 404)
    } else if (kind === "PARENT") {
      // parents keep their scope; completed flags are only computed for students
      const children = await getParentChildren(g.sub)
      const classIds = children.map((c) => c.classRoomId).filter((v): v is string => !!v)
      const visible =
        course.status === "PUBLISHED" && (course.classRoomId === null || classIds.includes(course.classRoomId))
      if (!visible) return fail("NOT_FOUND", "Course not found", 404)
    } else {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    // Students additionally receive their lesson completion flags (Phase 6
    // progress tracking) so the portal can render a progress bar.
    let completedLessonIds: string[] = []
    if (kind === "STUDENT") {
      const scope = await getStudentScope(g.sub)
      if (scope) {
        const rows = await db.lessonProgress.findMany({
          where: { studentId: scope.studentId, lesson: { courseId: id } },
          select: { lessonId: true },
        })
        completedLessonIds = rows.map((r) => r.lessonId)
      }
    }

    return ok({
      id: course.id,
      title: course.title,
      titleAr: course.titleAr,
      description: course.description,
      status: course.status,
      classRoom: course.classRoom ? { id: course.classRoom.id, name: course.classRoom.name, nameAr: course.classRoom.nameAr } : null,
      subject: { id: course.subject.id, name: course.subject.name, nameAr: course.subject.nameAr },
      teacherName: course.teacher?.fullName ?? null,
      lessons: course.lessons.map((l) => ({
        id: l.id,
        title: l.title,
        titleAr: l.titleAr,
        content: l.content,
        videoUrl: l.videoUrl,
        materialUrl: l.materialUrl,
        orderIndex: l.orderIndex,
        completed: kind === "STUDENT" ? completedLessonIds.includes(l.id) : null,
      })),
    })
  })
}

/** PATCH /api/v1/courses/[id] — partial update (lms:manage; teacher owns). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "lms:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const course = await db.course.findUnique({ where: { id } })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)

    const denied = await assertCanManage(g.session, course)
    if (denied) return denied

    const body = patchSchema.parse(await req.json())

    // Teacher scoping applies to the effective (post-update) class/subject pair.
    if (body.classRoomId !== undefined || body.subjectId !== undefined) {
      const nextClassRoomId = body.classRoomId !== undefined ? body.classRoomId : course.classRoomId
      const nextSubjectId = body.subjectId ?? course.subjectId
      if (nextClassRoomId && !(await db.classRoom.findUnique({ where: { id: nextClassRoomId } }))) {
        return fail("NOT_FOUND", "Class not found", 404)
      }
      if (body.subjectId && !(await db.subject.findUnique({ where: { id: nextSubjectId } }))) {
        return fail("NOT_FOUND", "Subject not found", 404)
      }
      const deniedScope = await assertTeacherTeaches(g.session, nextClassRoomId, nextSubjectId)
      if (deniedScope) return deniedScope
    }

    const updated = await db.course.update({
      where: { id },
      data: {
        classRoomId: body.classRoomId !== undefined ? body.classRoomId || null : undefined,
        subjectId: body.subjectId ?? undefined,
        title: body.title ?? undefined,
        titleAr: body.titleAr !== undefined ? body.titleAr || null : undefined,
        description: body.description !== undefined ? body.description || null : undefined,
        status: body.status ?? undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Course",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/courses/[id] — lessons cascade (lms:manage; teacher owns). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "lms:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const course = await db.course.findUnique({ where: { id } })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)

    const denied = await assertCanManage(g.session, course)
    if (denied) return denied

    await db.course.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Course",
      entityId: id,
      meta: { title: course.title },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
