// Timetable conflict detection.
// A slot conflicts when, on the same day, its time range overlaps another slot
// that shares the same class, the same teacher (a teacher cannot be in two
// rooms at once, and a class cannot have two lessons at once), or the same
// room (a room cannot host two lessons at once).

export interface SlotLike {
  id?: string
  dayOfWeek: number
  startTime: string // "HH:mm"
  endTime: string // "HH:mm"
  classRoomId: string
  teacherId?: string | null
  room?: string | null
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10))
  if (Number.isNaN(h) || Number.isNaN(m)) return -1
  return h * 60 + m
}

export function timeRangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const as = toMinutes(aStart)
  const ae = toMinutes(aEnd)
  const bs = toMinutes(bStart)
  const be = toMinutes(bEnd)
  if ([as, ae, bs, be].some((v) => v < 0)) return false
  return as < be && bs < ae
}

export interface ConflictResult {
  conflict: boolean
  reason?: "CLASS" | "TEACHER" | "ROOM"
  withSlotId?: string
}

/** Checks a candidate slot against existing slots (which may include the slot being edited). */
export function findConflict(
  candidate: SlotLike,
  existing: SlotLike[],
  opts?: { ignoreSlotId?: string; dayNames?: number[] }
): ConflictResult {
  // Basic sanity: end must be after start, day valid.
  const s = toMinutes(candidate.startTime)
  const e = toMinutes(candidate.endTime)
  if (s < 0 || e < 0 || s === -1 || e === -1 || e <= s) {
    return { conflict: true, reason: "CLASS" } // surfaced as validation error by caller
  }
  if (candidate.dayOfWeek < 0 || candidate.dayOfWeek > 6) {
    return { conflict: true, reason: "CLASS" }
  }

  for (const slot of existing) {
    if (opts?.ignoreSlotId && slot.id && slot.id === opts.ignoreSlotId) continue
    if (slot.dayOfWeek !== candidate.dayOfWeek) continue
    if (!timeRangesOverlap(candidate.startTime, candidate.endTime, slot.startTime, slot.endTime)) continue

    if (slot.classRoomId === candidate.classRoomId) {
      return { conflict: true, reason: "CLASS", withSlotId: slot.id }
    }
    if (candidate.teacherId && slot.teacherId && slot.teacherId === candidate.teacherId) {
      return { conflict: true, reason: "TEACHER", withSlotId: slot.id }
    }
    const candidateRoom = candidate.room?.trim().toLowerCase()
    const slotRoom = slot.room?.trim().toLowerCase()
    if (candidateRoom && slotRoom && candidateRoom === slotRoom) {
      return { conflict: true, reason: "ROOM", withSlotId: slot.id }
    }
  }
  return { conflict: false }
}

/** Yemen school week: Sunday(0) to Thursday(4); Fri(5)/Sat(6) weekend. */
export const SCHOOL_DAYS = [0, 1, 2, 3, 4]

export function isSchoolDay(dayOfWeek: number): boolean {
  return SCHOOL_DAYS.includes(dayOfWeek)
}
