// C8 — the drafting scaffold for one lesson day. The plan starts from the
// timetable (the slots for that class-subject on that weekday) and the class's
// existing course lessons; the teacher shapes goals/steps/materials/homework
// from there. Rule-generated scaffolding, not AI.
//
// GET /api/v1/lesson-plans/draft?classRoomId=&subjectId=&date=YYYY-MM-DD
//   TEACHER: only for a class-subject they teach. Portal admin: any.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPortalAdminRole, getTeacherEmployee } from "@/lib/portal"
import { db } from "@/lib/prisma"
import { dateString } from "@/lib/validation"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId") ?? ""
    const subjectId = url.searchParams.get("subjectId") ?? ""
    const date = url.searchParams.get("date") ?? ""
    // D4 — only dates that exist: 2026-13-45 answers 422, not a broken draft.
    const parsedDate = dateString.safeParse(date)
    if (!parsedDate.success || !classRoomId || !subjectId) {
      return fail("VALIDATION_ERROR", "classRoomId, subjectId and a real YYYY-MM-DD date are required", 422)
    }

    const employee = await getTeacherEmployee(g.session.sub)
    if (!employee) return fail("FORBIDDEN", "No staff profile linked", 403)
    if (!hasPortalAdminRole(g.session.roles)) {
      const classSubject = await db.classSubject.findFirst({
        where: { classRoomId, subjectId, teacherId: employee.id },
        select: { id: true },
      })
      if (!classSubject) return fail("NOT_TEACHING", "You do not teach this subject in this class", 403)
    }

    // The calendar weekday of the lesson day (UTC midnight keeps the pure
    // calendar answer: 2026-12-25 is a Thursday whatever the server timezone).
    const day = new Date(`${date}T00:00:00.000Z`)
    const dayOfWeek = day.getUTCDay()

    const [slots, courses] = await Promise.all([
      db.timetableSlot.findMany({
        where: { classRoomId, dayOfWeek, classSubject: { is: { subjectId } } },
        orderBy: { startTime: "asc" },
        select: { startTime: true, endTime: true, room: true },
      }),
      db.course.findMany({
        where: { schoolId: employee.schoolId, classRoomId, subjectId },
        orderBy: { id: "desc" },
        take: 3,
        select: {
          id: true,
          title: true,
          titleAr: true,
          status: true,
          lessons: { orderBy: { orderIndex: "asc" }, select: { id: true, title: true, titleAr: true, content: true, materialUrl: true } },
        },
      }),
    ])

    return ok({ date, dayOfWeek, slots, courses })
  })
}
