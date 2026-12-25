// C8 — lesson plans: a teacher's preparation for one class-subject lesson day
// (goals, steps, materials, homework, notes), drafted from the timetable and
// the class's course lessons. Rule-generated scaffolding, not AI.
//
// GET  /api/v1/lesson-plans            — a teacher lists their own plans; a
//                                        portal admin lists every plan.
// POST /api/v1/lesson-plans            — create one for a class-subject the
//                                        teacher actually teaches; plans are
//                                        authored by teachers only.
// Only the plan's teacher and portal admins may open it afterwards.
// Authorization is the role rule itself (TEACHER or a portal admin); the
// permission catalog carries no lesson-plan keys, so none is required here.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPortalAdminRole, getTeacherEmployee } from "@/lib/portal"
import { logAudit, getClientIp } from "@/lib/audit"

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")

const createSchema = z.object({
  classRoomId: z.string().min(1),
  subjectId: z.string().min(1),
  date: dateString,
  goals: z.string().min(1).max(20_000),
  steps: z.string().min(1).max(20_000),
  materials: z.string().max(20_000).optional(),
  homework: z.string().max(20_000).optional(),
  notes: z.string().max(20_000).optional(),
})

/** The UTC midnight of a YYYY-MM-DD calendar date (stable identity for the
 * unique class-subject-day constraint, whatever the server timezone is). */
export function lessonDate(date: string): Date {
  const d = new Date(`${date}T00:00:00.000Z`)
  if (Number.isNaN(d.getTime())) throw new Error("invalid date")
  return d
}

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }

    if (hasPortalAdminRole(g.session.roles)) {
      const plans = await db.lessonPlan.findMany({
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: {
          id: true, date: true, goals: true, steps: true, materials: true, homework: true, notes: true,
          classRoom: { select: { id: true, name: true, nameAr: true } },
          subject: { select: { id: true, name: true, nameAr: true } },
          teacher: { select: { fullName: true, fullNameAr: true } },
        },
      })
      return ok({ plans })
    }

    const employee = await getTeacherEmployee(g.session.sub)
    if (!employee) return fail("FORBIDDEN", "No staff profile linked", 403)
    const plans = await db.lessonPlan.findMany({
      where: { teacherId: employee.id },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        id: true, date: true, goals: true, steps: true, materials: true, homework: true, notes: true,
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { id: true, name: true, nameAr: true } },
      },
    })
    return ok({ plans })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }
    const body = createSchema.parse(await req.json())

    // Creating is a teacher's act: plans are authored by the teacher who gives
    // the lesson. Portal admins may open and manage every plan, but never author.
    if (!g.session.roles.includes("TEACHER")) {
      return fail("FORBIDDEN", "Lesson plans are written by the lesson's teacher", 403)
    }
    const employee = await getTeacherEmployee(g.session.sub)
    if (!employee) return fail("FORBIDDEN", "No staff profile linked", 403)
    const classSubject = await db.classSubject.findFirst({
      where: { classRoomId: body.classRoomId, subjectId: body.subjectId, teacherId: employee.id },
      select: { id: true },
    })
    if (!classSubject) return fail("NOT_TEACHING", "You do not teach this subject in this class", 403)

    const school = await db.classRoom.findUnique({ where: { id: body.classRoomId }, select: { schoolId: true } })
    if (!school) return fail("NOT_FOUND", "Class not found", 404)

    const plan = await db.lessonPlan.create({
      data: {
        schoolId: school.schoolId,
        classRoomId: body.classRoomId,
        subjectId: body.subjectId,
        teacherId: employee.id,
        date: lessonDate(body.date),
        goals: body.goals,
        steps: body.steps,
        materials: body.materials ?? null,
        homework: body.homework ?? null,
        notes: body.notes ?? null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "LessonPlan",
      entityId: plan.id,
      meta: { classRoomId: body.classRoomId, subjectId: body.subjectId, date: body.date },
      ip: getClientIp(req),
    })
    return ok({ plan })
  })
}
