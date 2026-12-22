// Lesson progress (Phase 6): students mark lessons complete; completion feeds
// course progress in the portal and course completion tracking in the LMS.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getStudentScope } from "@/lib/portal"

const postSchema = z.object({
  completed: z.boolean().default(true),
})

/** POST /api/v1/lessons/[id]/progress — mark/unmark lesson completion (STUDENT). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "Only students track lesson progress", 403)
    }
    const scope = await getStudentScope(g.session.sub)
    if (!scope) return fail("FORBIDDEN", "No student profile linked", 403)
    const { id } = await ctx.params

    const lesson = await db.lesson.findUnique({
      where: { id },
      select: { id: true, courseId: true, course: { select: { classRoomId: true, status: true } } },
    })
    if (!lesson) return fail("NOT_FOUND", "Lesson not found", 404)
    if (lesson.course.status !== "PUBLISHED") return fail("FORBIDDEN", "Course is not published", 403)
    // Students track progress on their own class courses (or school-wide ones).
    if (lesson.course.classRoomId && lesson.course.classRoomId !== scope.classRoomId) {
      return fail("FORBIDDEN", "Lesson is not part of your class courses", 403)
    }

    const body = postSchema.parse(await req.json().catch(() => ({})))

    if (body.completed) {
      await db.lessonProgress.upsert({
        where: { lessonId_studentId: { lessonId: id, studentId: scope.studentId } },
        create: { lessonId: id, studentId: scope.studentId },
        update: {},
      })
    } else {
      await db.lessonProgress.deleteMany({ where: { lessonId: id, studentId: scope.studentId } })
    }

    const done = await db.lessonProgress.count({ where: { lessonId: id, studentId: scope.studentId } })
    await logAudit({
      userId: g.session.sub,
      action: body.completed ? "UPDATE" : "DELETE",
      entity: "LessonProgress",
      entityId: id,
      meta: { courseId: lesson.courseId, completed: body.completed },
      ip: getClientIp(req),
    })

    return ok({ lessonId: id, completed: done > 0 })
  })
}
