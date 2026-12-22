import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { findConflict } from "@/lib/timetable"

const createSchema = z.object({
  classRoomId: z.string(),
  classSubjectId: z.string(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  room: z.string().trim().max(40).optional().or(z.literal("")),
})

/** GET /api/v1/timetable?classRoomId=.. | ?teacherId=.. — weekly slots. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "timetable:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId")
    const teacherId = url.searchParams.get("teacherId")
    if (!classRoomId && !teacherId) return fail("VALIDATION_ERROR", "classRoomId or teacherId required", 422)

    const slots = await db.timetableSlot.findMany({
      where: classRoomId ? { classRoomId } : { classSubject: { teacherId: teacherId! } },
      include: {
        classSubject: {
          include: {
            subject: { select: { name: true, nameAr: true, code: true } },
            teacher: { select: { id: true, fullName: true, fullNameAr: true } },
            classRoom: { select: { id: true, name: true, nameAr: true } },
          },
        },
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    })

    return ok({
      items: slots.map((s) => ({
        id: s.id,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        room: s.room,
        classRoomId: s.classRoomId,
        className: s.classSubject.classRoom.name,
        classNameAr: s.classSubject.classRoom.nameAr,
        subject: s.classSubject.subject.name,
        subjectAr: s.classSubject.subject.nameAr,
        subjectCode: s.classSubject.subject.code,
        teacherId: s.classSubject.teacher?.id ?? null,
        teacherName: s.classSubject.teacher?.fullName ?? null,
        teacherNameAr: s.classSubject.teacher?.fullNameAr ?? null,
        classSubjectId: s.classSubjectId,
      })),
    })
  })
}

/** POST /api/v1/timetable — create a slot; rejects class and teacher conflicts (409). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "timetable:manage")
    if (isGuardFailure(g)) return g.response
    const body = createSchema.parse(await req.json())

    const classSubject = await db.classSubject.findUnique({
      where: { id: body.classSubjectId },
      include: { subject: true, classRoom: true },
    })
    if (!classSubject) return fail("NOT_FOUND", "Class subject not found", 404)
    if (classSubject.classRoomId !== body.classRoomId) {
      return fail("VALIDATION_ERROR", "classSubjectId does not belong to classRoomId", 422)
    }

    const existing = await db.timetableSlot.findMany({
      where: { dayOfWeek: body.dayOfWeek },
      include: { classSubject: { select: { teacherId: true } } },
    })

    const candidate = {
      classRoomId: body.classRoomId,
      dayOfWeek: body.dayOfWeek,
      startTime: body.startTime,
      endTime: body.endTime,
      teacherId: classSubject.teacherId,
    }
    const clash = findConflict(candidate, existing)
    if (clash.conflict) {
      const msg =
        clash.reason === "TEACHER"
          ? "Teacher already has a lesson in this time range"
          : "Class already has a lesson in this time range"
      return fail("CONFLICT", msg, 409, { reason: clash.reason, withSlotId: clash.withSlotId })
    }

    const slot = await db.timetableSlot.create({
      data: {
        classRoomId: body.classRoomId,
        classSubjectId: body.classSubjectId,
        dayOfWeek: body.dayOfWeek,
        startTime: body.startTime,
        endTime: body.endTime,
        room: body.room || null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "TimetableSlot",
      entityId: slot.id,
      meta: { classRoomId: body.classRoomId, dayOfWeek: body.dayOfWeek, startTime: body.startTime },
      ip: getClientIp(req),
    })

    return ok({ id: slot.id }, 201)
  })
}
