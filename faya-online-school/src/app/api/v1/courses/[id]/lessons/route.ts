import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee, getStudentScope, getParentChildren } from "@/lib/portal"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

/**
 * GET /api/v1/courses/[id]/lessons — lessons of one course, role-scoped.
 * Students additionally receive their per-lesson completion flags so the
 * portal can render progress bars without a second round-trip.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const session = g.session
    const roles = session.roles
    const isAdmin = roles.some((r) => ADMIN_ROLES.has(r))
    const isTeacher = roles.includes("TEACHER")
    const isStudent = roles.includes("STUDENT")
    const isParent = roles.includes("PARENT")
    if (!isAdmin && !isTeacher && !isStudent && !isParent) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }
    const { id } = await ctx.params

    const course = await db.course.findUnique({
      where: { id },
      select: { id: true, status: true, classRoomId: true, teacherId: true },
    })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)

    if (isTeacher && !isAdmin) {
      const employee = await getTeacherEmployee(session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const owns = course.teacherId === employee.id
      if (!owns) {
        // Non-owner teachers may read published courses of classes they teach.
        const classIds = await db.classRoom
          .findMany({
            where: { OR: [{ homeroomTeacherId: employee.id }, { classSubjects: { some: { teacherId: employee.id } } }] },
            select: { id: true },
          })
          .then((rs) => rs.map((r) => r.id))
        if (!(course.status === "PUBLISHED" && course.classRoomId && classIds.includes(course.classRoomId))) {
          return fail("FORBIDDEN", "You cannot view this course", 403)
        }
      }
    } else if (isStudent) {
      const scope = await getStudentScope(session.sub)
      const allowed = course.status === "PUBLISHED" && (!course.classRoomId || course.classRoomId === scope?.classRoomId)
      if (!allowed) return fail("FORBIDDEN", "Course is not available for your class", 403)
    } else if (isParent && !isAdmin) {
      const children = await getParentChildren(session.sub)
      const classIds = [...new Set(children.map((c) => c.classRoomId).filter((v): v is string => !!v))]
      const allowed = course.status === "PUBLISHED" && (!course.classRoomId || classIds.includes(course.classRoomId))
      if (!allowed) return fail("FORBIDDEN", "Course is not available", 403)
    }

    const lessons = await db.lesson.findMany({
      where: { courseId: id },
      orderBy: { orderIndex: "asc" },
      select: { id: true, title: true, titleAr: true, content: true, videoUrl: true, materialUrl: true, orderIndex: true },
    })

    let completedIds: string[] = []
    if (isStudent) {
      const scope = await getStudentScope(session.sub)
      if (scope) {
        const rows = await db.lessonProgress.findMany({
          where: { studentId: scope.studentId, lesson: { courseId: id } },
          select: { lessonId: true },
        })
        completedIds = rows.map((r) => r.lessonId)
      }
    }

    return ok({
      items: lessons.map((l) => ({ ...l, completed: isStudent ? completedIds.includes(l.id) : null })),
      completedCount: isStudent ? completedIds.length : null,
    })
  })
}

const lessonSchema = z.object({
  title: z.string().trim().min(1).max(150),
  titleAr: z.string().trim().max(150).optional(),
  content: z.string().max(20000).optional(),
  videoUrl: z.url().max(500).optional(),
  materialUrl: z.url().max(500).optional(),
  orderIndex: z.number().int().min(0).optional(),
})

/** POST /api/v1/courses/[id]/lessons — add a lesson (course owner or admin). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "lms:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const course = await db.course.findUnique({ where: { id } })
    if (!course) return fail("NOT_FOUND", "Course not found", 404)

    const kind = g.session.roles.some((r) => ADMIN_ROLES.has(r)) ? "ADMIN" : "TEACHER"
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      if (course.teacherId !== employee.id) {
        return fail("FORBIDDEN", "You can only manage lessons on your own courses", 403)
      }
    } else if (kind !== "ADMIN") {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const body = lessonSchema.parse(await req.json())

    // Default: append after the last lesson.
    const max = await db.lesson.aggregate({ where: { courseId: id }, _max: { orderIndex: true } })
    const orderIndex = body.orderIndex ?? ((max._max.orderIndex ?? -1) + 1)

    const lesson = await db.lesson.create({
      data: {
        courseId: id,
        title: body.title,
        titleAr: body.titleAr || null,
        content: body.content || null,
        videoUrl: body.videoUrl || null,
        materialUrl: body.materialUrl || null,
        orderIndex,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Lesson",
      entityId: lesson.id,
      meta: { courseId: id, orderIndex },
      ip: getClientIp(req),
    })

    return ok({ id: lesson.id }, 201)
  })
}
