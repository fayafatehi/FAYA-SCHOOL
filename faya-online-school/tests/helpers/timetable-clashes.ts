/**
 * D1 — the one clash checker for timetable tests: no class, teacher or room
 * may have two lessons at the same time, also against lessons that already
 * exist (classes that are not being planned). Written independently of the
 * engine and of findConflict on purpose: a production bug must not be able
 * to hide from the test that guards it.
 *
 * Two lessons clash when they are on the same day and their time ranges
 * overlap (touching ranges do not). Teachers are resolved for suggested
 * slots from the requirements via `teacherOf`; existing slots carry their
 * own teacherId. Existing lessons only hold their TEACHER and ROOM — the
 * chosen classes' old slots are replaced, so a class clash against them is
 * meaningless, and an unplanned class never shares a class with a
 * suggestion.
 */
export interface ClashSlot {
  classRoomId: string
  dayOfWeek: number
  startTime: string
  endTime: string
  teacherId?: string | null
  room?: string | null
  classSubjectId?: string
}

const overlaps = (a: ClashSlot, b: ClashSlot): boolean =>
  a.dayOfWeek === b.dayOfWeek && a.startTime < b.endTime && b.startTime < a.endTime

const roomKey = (room: string | null | undefined): string | null => {
  const r = (room ?? "").trim().toLowerCase()
  return r ? r : null
}

export function findTimetableClashes(
  suggested: ClashSlot[],
  teacherOf: (classSubjectId: string) => string | null | undefined,
  existing: ClashSlot[] = []
): string[] {
  const clashes: string[] = []
  const teacherOfSlot = (s: ClashSlot): string | null =>
    s.teacherId ?? (s.classSubjectId ? teacherOf(s.classSubjectId) ?? null : null)
  const describe = (s: ClashSlot): string => `${s.dayOfWeek} ${s.startTime}-${s.endTime}`

  // Suggested lesson × suggested lesson: class, teacher and room.
  for (let i = 0; i < suggested.length; i++) {
    for (let j = i + 1; j < suggested.length; j++) {
      const a = suggested[i]
      const b = suggested[j]
      if (!overlaps(a, b)) continue
      if (a.classRoomId === b.classRoomId) {
        clashes.push(`class ${a.classRoomId} twice at ${describe(a)} (${a.classSubjectId ?? "?"} / ${b.classSubjectId ?? "?"})`)
      }
      const ta = teacherOfSlot(a)
      const tb = teacherOfSlot(b)
      if (ta && ta === tb) {
        clashes.push(`teacher ${ta} twice at ${describe(a)} (${a.classSubjectId ?? "?"} / ${b.classSubjectId ?? "?"})`)
      }
      const ra = roomKey(a.room)
      const rb = roomKey(b.room)
      if (ra && ra === rb) {
        clashes.push(`room ${ra} twice at ${describe(a)} (${a.classSubjectId ?? "?"} / ${b.classSubjectId ?? "?"})`)
      }
    }
  }

  // Suggested lesson × existing lesson: teacher and room hold.
  for (const a of suggested) {
    for (const b of existing) {
      if (!overlaps(a, b)) continue
      const ta = teacherOfSlot(a)
      const tb = b.teacherId ?? null
      if (ta && ta === tb) {
        clashes.push(
          `teacher ${ta} lands on an existing lesson of class ${b.classRoomId} at ${describe(b)} (${a.classSubjectId ?? "?"})`
        )
      }
      const ra = roomKey(a.room)
      const rb = roomKey(b.room)
      if (ra && rb && ra === rb) {
        clashes.push(
          `room ${ra} lands on an existing lesson of class ${b.classRoomId} at ${describe(b)} (${a.classSubjectId ?? "?"})`
        )
      }
    }
  }

  return clashes
}
