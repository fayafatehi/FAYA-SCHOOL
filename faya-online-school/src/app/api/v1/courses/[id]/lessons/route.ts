import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee } from "@/lib/portal"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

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
