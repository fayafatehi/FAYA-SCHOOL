// FUT-08 part 1 — timetable suggestion engine (fixed rules, deterministic).
//
// Staff pick the classes, the school days, the daily lesson times and how
// many lessons a week each subject needs. The engine places every lesson by
// fixed rules — no randomness, so the same input always gives the same
// suggestion:
//
//  1. Requirements are ordered by class, then subject name, then id.
//  2. Lessons of one subject are spread over the week: lesson k tries the
//     days in an order rotated by the requirement index and the lesson
//     number.
//  3. Inside a day the engine picks the earliest period where the class, the
//     teacher and the room are all free; when the teacher already teaches
//     that day it prefers a free period NEXT TO the teacher's other lesson,
//     so teachers get few gaps.
//  4. Existing slots of classes that are NOT being re-planned keep their
//     places: a suggestion can never put a class, a teacher or a room in two
//     places at once against them (the findConflict overlap rule, reused).
//     A slot whose times fall outside the chosen period grid still blocks the
//     chosen periods it overlaps for its teacher and its room.
//
// The work limit is a step budget (candidate checks), not a clock, so the
// suggestion stays deterministic. Every lesson that could not be placed
// comes back with the reason; nothing is hidden.

import { toMinutes, type SlotLike } from "@/lib/timetable"

export interface SuggestPeriod {
  startTime: string
  endTime: string
}

export interface SuggestRequirement {
  classSubjectId: string
  classRoomId: string
  subjectName: string
  teacherId: string | null
  lessonsPerWeek: number
  room?: string | null
}

export interface SuggestInput {
  classRoomIds: string[]
  days: number[]
  periods: SuggestPeriod[]
  requirements: SuggestRequirement[]
  /** Every timetable slot of the school. Slots of `classRoomIds` are being
   * replaced, so they do not constrain the suggestion. */
  existingSlots: (SlotLike & { classSubjectId?: string })[]
  /** Deterministic work limit in candidate checks (default 100_000). */
  maxSteps?: number
}

export interface SuggestSlot {
  classSubjectId: string
  classRoomId: string
  dayOfWeek: number
  startTime: string
  endTime: string
  room: string | null
}

export type SuggestUnplacedReason = "TOO_FEW_PERIODS" | "NO_FREE_SLOT" | "TIME_LIMIT"

export interface SuggestUnplaced {
  classSubjectId: string
  classRoomId: string
  subjectName: string
  teacherId: string | null
  wanted: number
  placed: number
  reason: SuggestUnplacedReason
}

export interface SuggestResult {
  slots: SuggestSlot[]
  unplaced: SuggestUnplaced[]
  stepsUsed: number
}

/** Ordered, de-duplicated day list (sorted ascending). */
function orderedDays(days: number[]): number[] {
  return [...new Set(days)].sort((a, b) => a - b)
}

/** Periods sorted by start time; entries with end <= start rejected. */
function orderedPeriods(periods: SuggestPeriod[]): SuggestPeriod[] {
  const valid = periods.filter((p) => toMinutes(p.startTime) >= 0 && toMinutes(p.endTime) > toMinutes(p.startTime))
  return [...valid].sort((a, b) => (a.startTime < b.startTime ? -1 : a.startTime > b.startTime ? 1 : 0))
}

export function suggestTimetable(input: SuggestInput): SuggestResult {
  const days = orderedDays(input.days)
  const periods = orderedPeriods(input.periods)
  const maxSteps = input.maxSteps ?? 100_000
  let steps = 0
  const limited = () => steps >= maxSteps

  const slots: SuggestSlot[] = []
  const unplaced: SuggestUnplaced[] = []

  // Occupancy maps. The chosen classes' slots are replaced, so only the
  // other classes' slots seed them.
  const chosen = new Set(input.classRoomIds)
  const classBusy = new Set<string>() // `${classRoomId}|${day}|${period}` — new placements only
  const teacherBusy = new Set<string>() // `${teacherId}|${day}|${period}`
  const roomBusy = new Set<string>() // `${room}|${day}|${period}`

  for (const s of input.existingSlots) {
    if (chosen.has(s.classRoomId)) continue
    for (let pi = 0; pi < periods.length; pi++) {
      steps++
      const p = periods[pi]
      // The exact period, or an overlapping range for a slot outside the
      // chosen grid, holds the slot's teacher and room for that period on
      // that day. (Class occupancy of an unchosen class never matters here —
      // only chosen classes get new slots.)
      const samePeriod = s.startTime === p.startTime && s.endTime === p.endTime
      let overlaps = false
      if (!samePeriod) {
        const s0 = toMinutes(s.startTime)
        const s1 = toMinutes(s.endTime)
        if (s0 >= 0 && s1 > s0) {
          const p0 = toMinutes(p.startTime)
          const p1 = toMinutes(p.endTime)
          overlaps = s0 < p1 && p0 < s1
        }
      }
      if (!samePeriod && !overlaps) continue
      if (s.teacherId) teacherBusy.add(`${s.teacherId}|${s.dayOfWeek}|${pi}`)
      const room = s.room?.trim().toLowerCase()
      if (room) roomBusy.add(`${room}|${s.dayOfWeek}|${pi}`)
    }
  }

  // Requirements ordered by class, subject name, id — stable, deterministic.
  const requirements = [...input.requirements]
    .filter((r) => r.lessonsPerWeek > 0)
    .sort((a, b) =>
      a.classRoomId < b.classRoomId
        ? -1
        : a.classRoomId > b.classRoomId
          ? 1
          : a.subjectName < b.subjectName
            ? -1
            : a.subjectName > b.subjectName
              ? 1
              : a.classSubjectId < b.classSubjectId
                ? -1
                : 1
    )

  const roomOf = (r: SuggestRequirement) => r.room?.trim().toLowerCase() || null

  const isFree = (r: SuggestRequirement, day: number, period: number): boolean => {
    if (classBusy.has(`${r.classRoomId}|${day}|${period}`)) return false
    if (r.teacherId && teacherBusy.has(`${r.teacherId}|${day}|${period}`)) return false
    const room = roomOf(r)
    if (room && roomBusy.has(`${room}|${day}|${period}`)) return false
    return true
  }

  const occupy = (slot: SuggestSlot, teacherId: string | null): void => {
    const period = periods.findIndex((p) => p.startTime === slot.startTime)
    if (period < 0) return
    classBusy.add(`${slot.classRoomId}|${slot.dayOfWeek}|${period}`)
    if (teacherId) teacherBusy.add(`${teacherId}|${slot.dayOfWeek}|${period}`)
    const room = slot.room?.trim().toLowerCase()
    if (room) roomBusy.add(`${room}|${slot.dayOfWeek}|${period}`)
  }

  let reqIndex = 0
  for (const r of requirements) {
    reqIndex++

    if (r.lessonsPerWeek > days.length * periods.length) {
      unplaced.push({
        classSubjectId: r.classSubjectId,
        classRoomId: r.classRoomId,
        subjectName: r.subjectName,
        teacherId: r.teacherId,
        wanted: r.lessonsPerWeek,
        placed: 0,
        reason: "TOO_FEW_PERIODS",
      })
      continue
    }

    let placed = 0
    let failed: SuggestUnplacedReason | null = null
    for (let k = 0; k < r.lessonsPerWeek; k++) {
      // Spread over the week: rotate the day order per requirement + lesson.
      const rotation = (reqIndex + k) % days.length
      const dayOrder = [...days.slice(rotation), ...days.slice(0, rotation)]

      let chosenDay: number | null = null
      let chosenPeriod: number | null = null

      for (const day of dayOrder) {
        if (limited()) break
        let firstFree: number | null = null
        let adjacentFree: number | null = null
        for (let pi = 0; pi < periods.length; pi++) {
          steps++
          if (!isFree(r, day, pi)) continue
          if (firstFree === null) firstFree = pi
          // Few gaps for teachers: prefer a free period next to one the
          // teacher already has that day.
          if (r.teacherId && adjacentFree === null) {
            const neighbour =
              teacherBusy.has(`${r.teacherId}|${day}|${pi - 1}`) || teacherBusy.has(`${r.teacherId}|${day}|${pi + 1}`)
            if (neighbour) adjacentFree = pi
          }
        }
        if (firstFree !== null) {
          chosenDay = day
          chosenPeriod = adjacentFree ?? firstFree
          break
        }
        if (limited()) break
      }

      if (limited() && chosenDay === null) {
        failed = "TIME_LIMIT"
        break
      }
      if (chosenDay === null || chosenPeriod === null) {
        failed = "NO_FREE_SLOT"
        break
      }

      const slot: SuggestSlot = {
        classSubjectId: r.classSubjectId,
        classRoomId: r.classRoomId,
        dayOfWeek: chosenDay,
        startTime: periods[chosenPeriod].startTime,
        endTime: periods[chosenPeriod].endTime,
        room: r.room?.trim() || null,
      }
      slots.push(slot)
      occupy(slot, r.teacherId)
      placed++
    }

    if (failed) {
      unplaced.push({
        classSubjectId: r.classSubjectId,
        classRoomId: r.classRoomId,
        subjectName: r.subjectName,
        teacherId: r.teacherId,
        wanted: r.lessonsPerWeek,
        placed,
        reason: failed,
      })
    }
  }

  return { slots, unplaced, stepsUsed: steps }
}
