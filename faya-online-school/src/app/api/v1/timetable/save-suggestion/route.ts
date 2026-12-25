import { createHash } from "crypto"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { findConflict, type SlotLike } from "@/lib/timetable"
import { nextReference } from "@/lib/seq"

const slotSchema = z.object({
  classRoomId: z.string(),
  classSubjectId: z.string(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  // The suggest endpoint answers room: null for subjects without a room, and
  // the screen sends the slots back exactly as it got them — null must be
  // accepted, not refused with 422.
  room: z.string().trim().max(40).nullable().optional().or(z.literal("")),
})

const saveSchema = z.object({
  slots: z.array(slotSchema).min(0),
  signature: z.string().min(1),
  /** The classes the suggestion was built for (the signature's scope — a
   * class whose suggestion placed nothing still counts). */
  classRoomIds: z.array(z.string()).min(1).max(30),
})

/**
 * POST /api/v1/timetable/save-suggestion — confirm a suggestion. ONE
 * transaction: the chosen classes' slots are replaced, every new slot is
 * clash-checked against the whole school's timetable as it is RIGHT NOW
 * (classes, teachers, rooms — including classes that were not chosen), and
 * the signature must still match what the suggestion was built on. Anything
 * else answers 409 and saves nothing.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "timetable:manage")
    if (isGuardFailure(g)) return g.response
    const body = saveSchema.parse(await req.json())

    const chosenIds = [...new Set(body.classRoomIds)]
    if (chosenIds.length === 0) return fail("VALIDATION_ERROR", "No classes to save", 422)
    // A suggestion that placed nothing must never wipe the chosen classes'
    // timetables — refuse instead of answering 200 with an empty replace.
    if (body.slots.length === 0) {
      return fail(
        "VALIDATION_ERROR",
        "The suggestion has no lessons to save — the timetable is not changed. Check the lessons-per-week requirements and suggest again.",
        422
      )
    }
    for (const s of body.slots) {
      if (!chosenIds.includes(s.classRoomId)) {
        return fail("VALIDATION_ERROR", "A slot's class is not among the suggestion's classes", 422)
      }
    }

    const signatureOf = (slots: { classRoomId: string; dayOfWeek: number; startTime: string; endTime: string; classSubjectId: string; room: string | null }[]) => {
      const canonical = slots
        .map((s) => `${s.classRoomId}|${s.dayOfWeek}|${s.startTime}|${s.endTime}|${s.classSubjectId}|${s.room ?? ""}`)
        .sort()
        .join("\n")
      return `v1:${createHash("sha1").update(canonical).digest("hex")}:${slots.length}`
    }

    try {
      // Serializable + nextReference (retry on P2002/P2034) around the WHOLE
      // transaction: two saves at the same moment cannot both read the same
      // pre-state on PostgreSQL — one commits, the loser sees the winner's
      // slots and answers 409. The whole run reruns on a serialization
      // conflict, which is safe because every check reads fresh data.
      const runTx = async () =>
        db.$transaction(
          async (tx) => {
          // Everything is checked against the timetable as it is INSIDE the
          // transaction, so two saves (or a save and a manual edit) take
          // turns: the loser sees the winner's slots and refuses.
          const chosenSlots = await tx.timetableSlot.findMany({
            where: { classRoomId: { in: chosenIds } },
            select: { classRoomId: true, dayOfWeek: true, startTime: true, endTime: true, classSubjectId: true, room: true },
          })
          if (signatureOf(chosenSlots) !== body.signature) {
            return { changed: true as const }
          }

          const classSubjects = await tx.classSubject.findMany({
            where: { id: { in: [...new Set(body.slots.map((s) => s.classSubjectId))] } },
            select: { id: true, classRoomId: true, teacherId: true },
          })
          const csById = new Map(classSubjects.map((cs) => [cs.id, cs]))
          for (const s of body.slots) {
            const cs = csById.get(s.classSubjectId)
            if (!cs || cs.classRoomId !== s.classRoomId) {
              return { badSubject: s.classSubjectId as string }
            }
          }

          // Lessons of classes from academic years that are not active are
          // ignored — they are not part of the running week and must not
          // block the new suggestion.
          const others = await tx.timetableSlot.findMany({
            where: { classRoomId: { notIn: chosenIds }, classRoom: { academicYear: { isActive: true } } },
            select: { id: true, classRoomId: true, dayOfWeek: true, startTime: true, endTime: true, room: true, classSubject: { select: { teacherId: true } } },
          })

          const accepted: { slot: (typeof body.slots)[number]; teacherId: string | null }[] = []
          for (const s of body.slots) {
            const teacherId = csById.get(s.classSubjectId)?.teacherId ?? null
            const candidate: SlotLike = {
              classRoomId: s.classRoomId,
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              endTime: s.endTime,
              room: s.room || null,
              teacherId,
            }
            // Against the other classes' slots as they are now, and against
            // the slots accepted earlier in this same batch.
            const clash = findConflict(candidate, [
              ...others.map((o) => ({ ...o, teacherId: o.classSubject.teacherId })),
              ...accepted.map((a) => ({
                classRoomId: a.slot.classRoomId,
                dayOfWeek: a.slot.dayOfWeek,
                startTime: a.slot.startTime,
                endTime: a.slot.endTime,
                room: a.slot.room || null,
                teacherId: a.teacherId,
              })),
            ])
            if (clash.conflict) {
              return { clash: { reason: clash.reason as string, slot: s } }
            }
            accepted.push({ slot: s, teacherId })
          }

          await tx.timetableSlot.deleteMany({ where: { classRoomId: { in: chosenIds } } })
          if (accepted.length > 0) {
            await tx.timetableSlot.createMany({
              data: accepted.map((a) => ({
                classRoomId: a.slot.classRoomId,
                classSubjectId: a.slot.classSubjectId,
                dayOfWeek: a.slot.dayOfWeek,
                startTime: a.slot.startTime,
                endTime: a.slot.endTime,
                room: a.slot.room || null,
              })),
            })
          }

          return { changed: false as const, saved: accepted.length, classes: chosenIds.length }
        },
        { isolationLevel: "Serializable", timeout: 30_000, maxWait: 10_000 }
        )
      const result = await nextReference(runTx)

      if ("changed" in result && result.changed) {
        return fail("TIMETABLE_CHANGED", "The timetable changed while you were working. Suggest again to see the current one.", 409)
      }
      if ("badSubject" in result) {
        return fail("VALIDATION_ERROR", "A slot's subject does not belong to its class", 422)
      }
      if ("clash" in result) {
        const reason = result.clash?.reason === "TEACHER" ? "teacher" : result.clash?.reason === "ROOM" ? "room" : "class"
        return fail("TIMETABLE_CLASH", `The timetable changed and the suggestion now clashes: ${reason} in two places at once. Suggest again.`, 409)
      }

      await logAudit({
        userId: g.session.sub,
        action: "UPDATE",
        entity: "Timetable",
        entityId: chosenIds.join(","),
        meta: { classes: (result as { classes: number }).classes, slots: (result as { saved: number }).saved, source: "suggestion" },
        ip: getClientIp(req),
      })

      return ok({ saved: (result as { saved: number }).saved, classes: (result as { classes: number }).classes })
    } catch (err) {
      // Concurrent writers on SQLite can surface as a transaction conflict —
      // the caller simply tries again against the winner's state.
      if (err instanceof Error && /TimetableChanged|rollback/.test(err.message)) {
        return fail("TIMETABLE_CHANGED", "The timetable changed while you were working. Suggest again to see the current one.", 409)
      }
      throw err
    }
  })
}
