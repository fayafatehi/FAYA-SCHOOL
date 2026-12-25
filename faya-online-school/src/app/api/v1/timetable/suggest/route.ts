import { createHash } from "crypto"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { suggestTimetable, type SuggestRequirement } from "@/lib/timetable-suggest"

const periodSchema = z.object({
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
})

const suggestSchema = z.object({
  classRoomIds: z.array(z.string()).min(1).max(30),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  periods: z.array(periodSchema).min(1).max(15),
  requirements: z
    .array(
      z.object({
        classSubjectId: z.string(),
        lessonsPerWeek: z.number().int().min(0).max(30),
        room: z.string().trim().max(40).optional().or(z.literal("")),
      })
    )
    .min(1),
})

/** FUT-08 part 1: the timetable slot digest of the chosen classes — the
 * suggest/save handshake. Save refuses when this no longer matches. */
export function timetableSignature(slots: { classRoomId: string; dayOfWeek: number; startTime: string; endTime: string; classSubjectId: string; room: string | null }[]): string {
  const canonical = slots
    .map((s) => `${s.classRoomId}|${s.dayOfWeek}|${s.startTime}|${s.endTime}|${s.classSubjectId}|${s.room ?? ""}`)
    .sort()
    .join("\n")
  return `v1:${createHash("sha1").update(canonical).digest("hex")}:${slots.length}`
}

/**
 * POST /api/v1/timetable/suggest — a fixed-rule timetable suggestion for the
 * chosen classes. Nothing is saved; the answer carries the current slots'
 * signature, and the save endpoint refuses when the timetable changed since.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "timetable:manage")
    if (isGuardFailure(g)) return g.response
    const body = suggestSchema.parse(await req.json())

    // Lesson times must not overlap or repeat — a duplicated or overlapping
    // time would silently shrink the usable week. Sorted by start, a new
    // time must start at or after the latest end seen so far.
    const sortedPeriods = [...body.periods].sort((a, b) => (a.startTime < b.startTime ? -1 : 1))
    let latestEnd = ""
    for (const p of sortedPeriods) {
      if (p.endTime <= p.startTime) {
        return fail("VALIDATION_ERROR", "A lesson time must end after it starts", 422)
      }
      if (latestEnd && p.startTime < latestEnd) {
        return fail("VALIDATION_ERROR", "Lesson times overlap or repeat — each time must start after the previous one ends", 422)
      }
      if (p.endTime > latestEnd) latestEnd = p.endTime
    }

    const chosenIds = [...new Set(body.classRoomIds)]
    const classSubjects = await db.classSubject.findMany({
      where: { id: { in: body.requirements.map((r) => r.classSubjectId) } },
      include: { subject: { select: { name: true, nameAr: true } } },
    })
    const byId = new Map(classSubjects.map((cs) => [cs.id, cs]))
    const requirements: SuggestRequirement[] = []
    for (const r of body.requirements) {
      const cs = byId.get(r.classSubjectId)
      if (!cs) return fail("NOT_FOUND", `Class subject not found: ${r.classSubjectId}`, 404)
      if (!chosenIds.includes(cs.classRoomId)) {
        return fail("VALIDATION_ERROR", "A requirement's class is not among the chosen classes", 422)
      }
      requirements.push({
        classSubjectId: cs.id,
        classRoomId: cs.classRoomId,
        subjectName: cs.subject.name,
        teacherId: cs.teacherId,
        lessonsPerWeek: r.lessonsPerWeek,
        room: r.room || null,
      })
    }

    // Every slot of the school seeds the occupancy: the suggestion must hold
    // against classes that were not chosen too. Lessons of classes from
    // academic years that are not active are ignored — they are not part of
    // the running week.
    const existingSlots = await db.timetableSlot.findMany({
      where: { classRoom: { academicYear: { isActive: true } } },
      select: {
        classRoomId: true,
        classSubjectId: true,
        dayOfWeek: true,
        startTime: true,
        endTime: true,
        room: true,
        classSubject: { select: { teacherId: true } },
      },
    })

    const result = suggestTimetable({
      classRoomIds: chosenIds,
      days: body.days,
      periods: body.periods,
      requirements,
      existingSlots: existingSlots.map((s) => ({
        classRoomId: s.classRoomId,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        room: s.room,
        teacherId: s.classSubject.teacherId,
        classSubjectId: s.classSubjectId,
      })),
    })

    const chosenSlots = await db.timetableSlot.findMany({
      where: { classRoomId: { in: chosenIds } },
      select: { classRoomId: true, dayOfWeek: true, startTime: true, endTime: true, classSubjectId: true, room: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "TimetableSuggestion",
      entityId: chosenIds.join(","),
      meta: { classes: chosenIds.length, placed: result.slots.length, unplaced: result.unplaced.length },
      ip: getClientIp(req),
    })

    return ok({
      slots: result.slots,
      unplaced: result.unplaced,
      stepsUsed: result.stepsUsed,
      signature: timetableSignature(chosenSlots),
      basis: { classRoomIds: chosenIds, days: body.days, periods: body.periods },
    })
  })
}
