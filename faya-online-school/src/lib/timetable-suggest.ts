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
  let cap = maxSteps
  const limited = () => steps >= cap

  // Occupancy maps. The chosen classes' slots are replaced, so only the
  // other classes' slots seed them. Placed (new) slots are additionally
  // indexed so the repair step can find and move them.
  const chosen = new Set(input.classRoomIds)
  const classBusy = new Set<string>() // `${classRoomId}|${day}|${period}` — new placements only
  const teacherBusy = new Set<string>() // `${teacherId}|${day}|${period}`
  const roomBusy = new Set<string>() // `${room}|${day}|${period}`
  interface Placed extends SuggestSlot {
    teacherId: string | null
    pi: number
  }
  const unplaced: SuggestUnplaced[] = []
  const placed: Placed[] = []
  const teacherSlotIdx = new Map<string, Placed>() // movable placed slots only
  const roomSlotIdx = new Map<string, Placed>()
  const classSlotIdx = new Map<string, Placed>()
  // Lessons per subject per day — the no-twice rule prefers a day where the
  // subject has no lesson yet while another day still has a free slot for it.
  const subjectDayCount = new Map<string, Map<number, number>>()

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
  // 0 lessons a week means 0: the requirement is simply dropped.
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
  const reqByCs = new Map(requirements.map((r) => [r.classSubjectId, r]))

  const roomOf = (r: SuggestRequirement) => r.room?.trim().toLowerCase() || null

  const isFree = (r: SuggestRequirement, day: number, period: number): boolean => {
    if (classBusy.has(`${r.classRoomId}|${day}|${period}`)) return false
    if (r.teacherId && teacherBusy.has(`${r.teacherId}|${day}|${period}`)) return false
    const room = roomOf(r)
    if (room && roomBusy.has(`${room}|${day}|${period}`)) return false
    return true
  }

  const occupy = (slot: Placed): void => {
    const key = `${slot.classRoomId}|${slot.dayOfWeek}|${slot.pi}`
    classBusy.add(key)
    classSlotIdx.set(key, slot)
    if (slot.teacherId) {
      const tkey = `${slot.teacherId}|${slot.dayOfWeek}|${slot.pi}`
      teacherBusy.add(tkey)
      teacherSlotIdx.set(tkey, slot)
    }
    const room = slot.room?.trim().toLowerCase()
    if (room) {
      const rkey = `${room}|${slot.dayOfWeek}|${slot.pi}`
      roomBusy.add(rkey)
      roomSlotIdx.set(rkey, slot)
    }
    const perDay = subjectDayCount.get(slot.classSubjectId) ?? new Map<number, number>()
    perDay.set(slot.dayOfWeek, (perDay.get(slot.dayOfWeek) ?? 0) + 1)
    subjectDayCount.set(slot.classSubjectId, perDay)
  }

  const unoccupy = (slot: Placed): void => {
    const key = `${slot.classRoomId}|${slot.dayOfWeek}|${slot.pi}`
    classBusy.delete(key)
    classSlotIdx.delete(key)
    if (slot.teacherId) {
      const tkey = `${slot.teacherId}|${slot.dayOfWeek}|${slot.pi}`
      teacherBusy.delete(tkey)
      teacherSlotIdx.delete(tkey)
    }
    const room = slot.room?.trim().toLowerCase()
    if (room) {
      const rkey = `${room}|${slot.dayOfWeek}|${slot.pi}`
      roomBusy.delete(rkey)
      roomSlotIdx.delete(rkey)
    }
    const perDay = subjectDayCount.get(slot.classSubjectId)
    if (perDay) {
      const left = (perDay.get(slot.dayOfWeek) ?? 1) - 1
      if (left <= 0) perDay.delete(slot.dayOfWeek)
      else perDay.set(slot.dayOfWeek, left)
    }
  }

  const place = (r: SuggestRequirement, day: number, pi: number): void => {
    const slot: Placed = {
      classSubjectId: r.classSubjectId,
      classRoomId: r.classRoomId,
      dayOfWeek: day,
      startTime: periods[pi].startTime,
      endTime: periods[pi].endTime,
      room: r.room?.trim() || null,
      teacherId: r.teacherId,
      pi,
    }
    placed.push(slot)
    occupy(slot)
  }

  // Earliest free period on a day, preferring a period next to one the
  // teacher already has that day (few gaps).
  const freePeriodOn = (r: SuggestRequirement, day: number): number | null => {
    let firstFree: number | null = null
    let adjacentFree: number | null = null
    for (let pi = 0; pi < periods.length; pi++) {
      steps++
      if (!isFree(r, day, pi)) continue
      if (firstFree === null) firstFree = pi
      if (r.teacherId && adjacentFree === null) {
        const neighbour =
          teacherBusy.has(`${r.teacherId}|${day}|${pi - 1}`) || teacherBusy.has(`${r.teacherId}|${day}|${pi + 1}`)
        if (neighbour) adjacentFree = pi
      }
    }
    return adjacentFree ?? firstFree
  }

  // The rule: never put a subject twice on one day while another day has a
  // free time for it. Days without the subject come first; a day that
  // already holds the subject is only used when no other day could take it.
  const pickSlot = (r: SuggestRequirement, dayOrder: number[]): { day: number; pi: number } | null => {
    const held = subjectDayCount.get(r.classSubjectId)
    for (const day of dayOrder) {
      if (limited()) break
      if (held?.get(day)) continue
      const pi = freePeriodOn(r, day)
      if (pi !== null) return { day, pi }
    }
    for (const day of dayOrder) {
      if (limited()) break
      const pi = freePeriodOn(r, day)
      if (pi !== null) return { day, pi }
    }
    return null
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

    let placedCount = 0
    let failed: SuggestUnplacedReason | null = null
    for (let k = 0; k < r.lessonsPerWeek; k++) {
      // Spread over the week: rotate the day order per requirement + lesson.
      const rotation = (reqIndex + k) % days.length
      const dayOrder = [...days.slice(rotation), ...days.slice(0, rotation)]

      const picked = pickSlot(r, dayOrder)
      if (limited() && !picked) {
        failed = "TIME_LIMIT"
        break
      }
      if (!picked) {
        failed = "NO_FREE_SLOT"
        break
      }
      place(r, picked.day, picked.pi)
      placedCount++
    }

    if (failed) {
      unplaced.push({
        classSubjectId: r.classSubjectId,
        classRoomId: r.classRoomId,
        subjectName: r.subjectName,
        teacherId: r.teacherId,
        wanted: r.lessonsPerWeek,
        placed: placedCount,
        reason: failed,
      })
    }
  }

  // ---- Fixed-order repair step -------------------------------------------------
  // A greedy pass can leave lessons out even though a full week exists: the
  // first classes grab slots their teachers need later, and the last classes'
  // holes are all held by fully-booked classes. The repair step walks the
  // unplaced lessons in the same fixed order and frees a slot by DISPLACING
  // the placed lesson that blocks it (same teacher or same room); that
  // lesson looks for its own new home, displacing further lessons in a
  // bounded chain until one lands in a slot that is free for it. Every step
  // shares the same deterministic work limit, so the result stays
  // deterministic.
  const MAX_REPAIR_DEPTH = 40
  const inFlight = new Set<Placed>() // lessons that already have their new place in this chain

  const placedCountOf = (classSubjectId: string): number =>
    placed.reduce((n, s) => (s.classSubjectId === classSubjectId ? n + 1 : n), 0)

  const hasFreeSlotOnAnotherDay = (r: SuggestRequirement, exceptDay: number): boolean => {
    for (const day of days) {
      if (day === exceptDay) continue
      for (let pi = 0; pi < periods.length; pi++) {
        steps++
        if (isFree(r, day, pi)) return true
      }
    }
    return false
  }

  // The subject-day rule: never put a subject twice on one day while another
  // day has a free time for it.
  let strict = true
  const respectsSubjectDayRule = (r: SuggestRequirement, day: number): boolean => {
    const held = subjectDayCount.get(r.classSubjectId)?.get(day) ?? 0
    if (held === 0) return true
    if (strict) return false
    return !hasFreeSlotOnAnotherDay(r, day)
  }

  const moveTo = (slot: Placed, day: number, pi: number): void => {
    slot.dayOfWeek = day
    slot.startTime = periods[pi].startTime
    slot.endTime = periods[pi].endTime
    slot.pi = pi
  }

  // A lifted lesson looks for a new home. It takes the place BEFORE the lesson
  // it pushed out looks for its own, so no later move can use the same place,
  // and lessons already moved in this chain are never moved again.
  const findHome = (lesson: Placed, depth: number): boolean => {
    if (limited() || depth > MAX_REPAIR_DEPTH) return false
    const lr = reqByCs.get(lesson.classSubjectId)
    if (!lr) return false
    for (const day of days) {
      if (limited()) break
      for (let pi = 0; pi < periods.length; pi++) {
        steps++
        if (day === lesson.dayOfWeek && pi === lesson.pi) continue // its old spot
        if (!respectsSubjectDayRule(lr, day)) continue
        const classBlocker = classSlotIdx.get(`${lesson.classRoomId}|${day}|${pi}`) ?? null
        const teacherBlocker = lesson.teacherId ? (teacherSlotIdx.get(`${lesson.teacherId}|${day}|${pi}`) ?? null) : null
        const roomLower = lesson.room?.trim().toLowerCase()
        const roomBlocker = roomLower ? (roomSlotIdx.get(`${roomLower}|${day}|${pi}`) ?? null) : null
        // Held by a class that is not being planned: that lesson can't move.
        if (!teacherBlocker && lesson.teacherId && teacherBusy.has(`${lesson.teacherId}|${day}|${pi}`)) continue
        if (!roomBlocker && roomLower && roomBusy.has(`${roomLower}|${day}|${pi}`)) continue
        const blockers = [...new Set([classBlocker, teacherBlocker, roomBlocker].filter((b) => b !== null))] as Placed[]
        if (blockers.length === 0) {
          moveTo(lesson, day, pi)
          occupy(lesson)
          return true
        }
        if (blockers.length > 1) continue
        const m = blockers[0]
        if (inFlight.has(m)) continue // already moved in this chain
        // Take the place FIRST, so nothing later in the chain can use it.
        const old = { day: lesson.dayOfWeek, pi: lesson.pi }
        unoccupy(m)
        moveTo(lesson, day, pi)
        occupy(lesson)
        inFlight.add(lesson)
        if (findHome(m, depth + 1)) {
          inFlight.delete(lesson)
          return true
        }
        inFlight.delete(lesson)
        unoccupy(lesson)
        moveTo(lesson, old.day, old.pi)
        occupy(m)
      }
    }
    return false
  }

  // Round 1 never puts a subject twice on one day. Round 2 allows it, only for
  // lessons that still have no place, and only when no other day is free.
  for (const round of [1, 2]) {
    strict = round === 1
    cap = strict ? Math.floor(maxSteps / 2) : maxSteps
    for (const u of [...unplaced]) {
      if (u.reason === "TOO_FEW_PERIODS") continue // can never fit — not repairable
      const r = reqByCs.get(u.classSubjectId)
      if (!r) continue
      let missing = u.wanted - u.placed
      while (missing > 0 && !limited()) {
        let done = false

        // (a) a slot may have freed up during this repair round — try a direct
        // placement first, subject-free days first (the rule).
        const heldRef = subjectDayCount.get(r.classSubjectId)
        const directPasses: ((day: number) => boolean)[] = [(day) => !(heldRef?.get(day) ?? 0), () => true]
        for (const wantDay of directPasses) {
          if (done || limited()) break
          for (const day of days) {
            if (done || limited()) break
            if (!wantDay(day)) continue
            for (let pi = 0; pi < periods.length; pi++) {
              steps++
              if (!isFree(r, day, pi)) continue
              place(r, day, pi)
              done = true
              break
            }
          }
        }
        if (done) {
          missing--
          continue
        }

        // (b) displace one movable placed lesson that blocks a usable slot.
        for (const day of days) {
          if (done || limited()) break
          for (let pi = 0; pi < periods.length; pi++) {
            steps++
            if (classBusy.has(`${r.classRoomId}|${day}|${pi}`)) continue // own class busy
            if (!respectsSubjectDayRule(r, day)) continue // the subject rule
            const tkey = r.teacherId ? `${r.teacherId}|${day}|${pi}` : null
            const roomLower = roomOf(r)
            const rkey = roomLower ? `${roomLower}|${day}|${pi}` : null
            const teacherBlocked = tkey !== null && teacherBusy.has(tkey)
            const roomBlocked = rkey !== null && roomBusy.has(rkey)
            if (!teacherBlocked && !roomBlocked) continue // direct pass would have placed
            const bTeacher = teacherBlocked ? (teacherSlotIdx.get(tkey!) ?? null) : null
            const bRoom = roomBlocked ? (roomSlotIdx.get(rkey!) ?? null) : null
            // Held by a class that is not being planned: that lesson can't move.
            if ((teacherBlocked && !bTeacher) || (roomBlocked && !bRoom)) continue
            const blockers = [...new Set([bTeacher, bRoom].filter((b) => b !== null))] as Placed[]
            if (blockers.length !== 1) continue // blocked by an unchosen class or by two lessons
            const blocker = blockers[0]
            if (blocker.classRoomId === r.classRoomId) continue
            unoccupy(blocker)
            place(r, day, pi)
            const mine = placed[placed.length - 1]
            inFlight.add(mine)
            done = findHome(blocker, 1)
            inFlight.delete(mine)
            if (!done) {
              unoccupy(mine)
              placed.pop()
              occupy(blocker)
            }
            if (done) break
          }
        }
        if (!done) break // this requirement cannot be repaired further
        missing--
      }
      // Refresh the entry: fully-repaired requirements leave the list.
      const nowPlaced = placedCountOf(u.classSubjectId)
      u.placed = nowPlaced
      if (nowPlaced >= u.wanted) {
        unplaced.splice(unplaced.indexOf(u), 1)
      }
    }
  }

  const out: SuggestSlot[] = placed.map((s) => ({
    classSubjectId: s.classSubjectId,
    classRoomId: s.classRoomId,
    dayOfWeek: s.dayOfWeek,
    startTime: s.startTime,
    endTime: s.endTime,
    room: s.room,
  }))
  return { slots: out, unplaced, stepsUsed: steps }
}