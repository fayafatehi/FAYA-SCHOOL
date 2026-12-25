import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { findConflict, type ConflictResult, type SlotLike } from "@/lib/timetable"
import { nextReference } from "@/lib/seq"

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

    const candidate = {
      classRoomId: body.classRoomId,
      dayOfWeek: body.dayOfWeek,
      startTime: body.startTime,
      endTime: body.endTime,
      teacherId: classSubject.teacherId,
      room: body.room || null,
    }

    // Re-check conflicts inside a Serializable transaction (via nextReference,
    // which retries on serialization conflicts) so concurrent inserts that
    // pass the check outside a transaction cannot both commit. The existing
    // rows carry teacherId FROM the class subject — without it a teacher can
    // be booked in two classes at the same time, because findConflict compares
    // candidate.teacherId against slot.teacherId at the top level.
    type SlotOutcome = { ok: true; id: string } | { ok: false; conflict: ConflictResult }
    const runTx = async () =>
      db.$transaction(
        async (tx): Promise<SlotOutcome> => {
          // Lessons of classes from academic years that are not active are
          // ignored — they are not part of the running week.
          const rows = await tx.timetableSlot.findMany({
            where: { dayOfWeek: body.dayOfWeek, classRoom: { academicYear: { isActive: true } } },
            include: { classSubject: { select: { teacherId: true } } },
          })
          const existing: SlotLike[] = rows.map((s) => ({
            id: s.id,
            classRoomId: s.classRoomId,
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            room: s.room,
            teacherId: s.classSubject.teacherId,
          }))
          const clash = findConflict(candidate, existing)
          if (clash.conflict) return { ok: false, conflict: clash }
          const slot = await tx.timetableSlot.create({
            data: {
              classRoomId: body.classRoomId,
              classSubjectId: body.classSubjectId,
              dayOfWeek: body.dayOfWeek,
              startTime: body.startTime,
              endTime: body.endTime,
              room: body.room || null,
            },
            select: { id: true },
          })
          return { ok: true, id: slot.id }
        },
        { isolationLevel: "Serializable", timeout: 30_000, maxWait: 10_000 }
      )
    const outcome = await nextReference(runTx)

    if (!outcome.ok) {
      const clash = outcome.conflict
      const msg =
        clash.reason === "TEACHER"
          ? "Teacher already has a lesson in this time range"
          : clash.reason === "ROOM"
            ? "Room already booked for an overlapping slot"
            : "Class already has a lesson in this time range"
      return fail("CONFLICT", msg, 409, { reason: clash.reason, withSlotId: clash.withSlotId })
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "TimetableSlot",
      entityId: outcome.id,
      meta: { classRoomId: body.classRoomId, dayOfWeek: body.dayOfWeek, startTime: body.startTime, room: body.room || null },
      ip: getClientIp(req),
    })

    return ok({ id: outcome.id }, 201)
  })
}
