// Task 13 — the fixed-rule timetable suggestion engine. Pure unit tests on
// src/lib/timetable-suggest.ts: determinism, holding against classes that
// were not chosen, too few times, a teacher in two classes, spreading over
// the week, the work limit, and a 30-class school.

import { suggestTimetable, type SuggestInput, type SuggestRequirement } from "@/lib/timetable-suggest"

const DAYS = [0, 1, 2, 3, 4]
const PERIODS = [
  { startTime: "08:00", endTime: "08:45" },
  { startTime: "08:55", endTime: "09:40" },
  { startTime: "09:50", endTime: "10:35" },
  { startTime: "10:45", endTime: "11:30" },
]

function req(classSubjectId: string, classRoomId: string, subjectName: string, lessonsPerWeek: number, teacherId: string | null = null, room: string | null = null): SuggestRequirement {
  return { classSubjectId, classRoomId, subjectName, teacherId, lessonsPerWeek, room }
}

function base(overrides: Partial<SuggestInput> = {}): SuggestInput {
  return {
    classRoomIds: ["c1"],
    days: DAYS,
    periods: PERIODS,
    requirements: [req("cs1", "c1", "Mathematics", 4)],
    existingSlots: [],
    ...overrides,
  }
}

describe("suggestTimetable", () => {
  it("is deterministic: the same input gives the same suggestion", () => {
    const input = base({
      requirements: [req("cs1", "c1", "Mathematics", 4, "t1"), req("cs2", "c1", "Arabic", 3, "t2")],
      existingSlots: [{ classRoomId: "c9", dayOfWeek: 0, startTime: "08:00", endTime: "08:45", teacherId: "t1" }],
    })
    const a = suggestTimetable(input)
    const b = suggestTimetable(input)
    expect(a).toEqual(b)
  })

  it("places every requested lesson", () => {
    const r = suggestTimetable(base())
    expect(r.slots).toHaveLength(4)
    expect(r.unplaced).toHaveLength(0)
    expect(r.slots.every((s) => s.classRoomId === "c1" && s.classSubjectId === "cs1")).toBe(true)
  })

  it("spreads a subject over the week: 5 lessons land on 5 distinct days", () => {
    const r = suggestTimetable(base({ requirements: [req("cs1", "c1", "Mathematics", 5)] }))
    expect(r.slots).toHaveLength(5)
    expect(new Set(r.slots.map((s) => s.dayOfWeek)).size).toBe(5)
  })

  it("holds against the timetable of a class that was not chosen (teacher busy)", () => {
    // Teacher t1 already teaches the UNCHOSEN class c9 on Sunday 08:00-08:45
    // — the suggestion may not place t1 anywhere overlapping that slot.
    const r = suggestTimetable(
      base({
        classRoomIds: ["c1"],
        requirements: [req("cs1", "c1", "Mathematics", 8, "t1")],
        existingSlots: [{ classRoomId: "c9", dayOfWeek: 0, startTime: "08:00", endTime: "08:45", teacherId: "t1" }],
      })
    )
    expect(r.slots.every((s) => !(s.dayOfWeek === 0 && s.startTime === "08:00"))).toBe(true)
    // 8 lessons across 5 days × 4 periods with one blocked slot: still placeable.
    expect(r.unplaced).toHaveLength(0)
  })

  it("holds against an off-grid slot of an unchosen class (overlapping range)", () => {
    // The other class has 08:30-09:00 on Monday: it overlaps both the
    // 08:00 and 08:55 periods, so the teacher is busy there.
    const r = suggestTimetable(
      base({
        requirements: [req("cs1", "c1", "Mathematics", 4, "t1")],
        existingSlots: [{ classRoomId: "c9", dayOfWeek: 1, startTime: "08:30", endTime: "09:00", teacherId: "t1" }],
      })
    )
    expect(r.slots.every((s) => !(s.dayOfWeek === 1 && (s.startTime === "08:00" || s.startTime === "08:55")))).toBe(true)
    expect(r.unplaced).toHaveLength(0)
  })

  it("a teacher in two classes is never in two places at once", () => {
    const r = suggestTimetable(
      base({
        classRoomIds: ["c1", "c2"],
        requirements: [req("cs1", "c1", "Mathematics", 8, "t1"), req("cs2", "c2", "Mathematics", 8, "t1")],
      })
    )
    // 16 placements, all taught by t1 — every (day, period) pair unique.
    const keys = r.slots.map((s) => `${s.dayOfWeek}|${s.startTime}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect(r.unplaced).toHaveLength(0)
  })

  it("a room is never in two places at once", () => {
    const r = suggestTimetable(
      base({
        classRoomIds: ["c1", "c2"],
        requirements: [req("cs1", "c1", "Mathematics", 8, "t1", "Lab 1"), req("cs2", "c2", "Chemistry", 8, "t2", "Lab 1")],
      })
    )
    const keys = r.slots.map((s) => `${s.dayOfWeek}|${s.startTime}|${(s.room ?? "").toLowerCase()}`)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("too few times: the unplaced lesson says so and is not hidden", () => {
    // 7 lessons but only 6 day-period pairs (2 periods × 3 days).
    const r = suggestTimetable(
      base({
        days: [0, 1, 2],
        periods: PERIODS.slice(0, 2),
        requirements: [req("cs1", "c1", "Mathematics", 7)],
      })
    )
    expect(r.slots).toHaveLength(0)
    expect(r.unplaced).toHaveLength(1)
    expect(r.unplaced[0].reason).toBe("TOO_FEW_PERIODS")
    expect(r.unplaced[0].wanted).toBe(7)
    expect(r.unplaced[0].placed).toBe(0)
  })

  it("no free slot left: the reason is NO_FREE_SLOT", () => {
    // The teacher teaches the unchosen class in EVERY period of every day.
    const busy = DAYS.flatMap((d) => PERIODS.map((p) => ({ classRoomId: "c9", dayOfWeek: d, startTime: p.startTime, endTime: p.endTime, teacherId: "t1" })))
    const r = suggestTimetable(base({ requirements: [req("cs1", "c1", "Mathematics", 2, "t1")], existingSlots: busy }))
    expect(r.slots).toHaveLength(0)
    expect(r.unplaced).toHaveLength(1)
    expect(r.unplaced[0].reason).toBe("NO_FREE_SLOT")
  })

  it("the work limit stops the search and says TIME_LIMIT", () => {
    const r = suggestTimetable(base({ requirements: [req("cs1", "c1", "Mathematics", 4)], maxSteps: 2 }))
    expect(r.unplaced).toHaveLength(1)
    expect(r.unplaced[0].reason).toBe("TIME_LIMIT")
    expect(r.slots.length).toBeLessThan(4)
  })

  it("prefers periods next to the teacher's other lesson (few gaps)", () => {
    // t1 teaches the unchosen class on Monday period 0; the second lesson of
    // the subject lands adjacent (period 1) rather than leaving a gap.
    const r = suggestTimetable(
      base({
        requirements: [req("cs1", "c1", "Mathematics", 2, "t1")],
        existingSlots: [{ classRoomId: "c9", dayOfWeek: 1, startTime: "08:00", endTime: "08:45", teacherId: "t1" }],
      })
    )
    const monday = r.slots.filter((s) => s.dayOfWeek === 1)
    expect(monday.some((s) => s.startTime === "08:55")).toBe(true)
  })

  it("a school with 30 classes: every lesson placed, no clash, within the budget", () => {
    const classRoomIds: string[] = []
    const requirements: SuggestRequirement[] = []
    const existingSlots: SuggestInput["existingSlots"] = []
    // 20 teachers: 30 classes × 9 lessons = 270 placements, ~13 per teacher —
    // comfortably inside the 5×4 grid.
    const teacherOf = (i: number, j: number) => `t${((i * 3 + j) % 20) + 1}`
    for (let i = 1; i <= 30; i++) {
      const cid = `c${i}`
      classRoomIds.push(cid)
      requirements.push(req(`cs${i}-a`, cid, "Mathematics", 4, teacherOf(i, 0)))
      requirements.push(req(`cs${i}-b`, cid, "Arabic", 3, teacherOf(i, 1)))
      requirements.push(req(`cs${i}-c`, cid, "Science", 2, teacherOf(i, 2), i <= 3 ? "Lab 1" : null))
      // One existing slot per class on an old grid, so the school is not empty.
      existingSlots.push({ classRoomId: `other${i}`, dayOfWeek: i % 5, startTime: "07:00", endTime: "07:45", teacherId: teacherOf(i, 0) })
    }
    const r = suggestTimetable(base({ classRoomIds, requirements, existingSlots, maxSteps: 200_000 }))
    expect(r.unplaced).toHaveLength(0)
    expect(r.slots).toHaveLength(30 * 9)

    // Class uniqueness: one lesson per class per (day, period).
    const classKeys = r.slots.map((s) => `${s.classRoomId}|${s.dayOfWeek}|${s.startTime}`)
    expect(new Set(classKeys).size).toBe(classKeys.length)
    // Teacher uniqueness: no (teacher, day, period) twice.
    const teacherKeyOf = (csId: string) => requirements.find((q) => q.classSubjectId === csId)!.teacherId
    const teacherKeys = r.slots.map((s) => `${teacherKeyOf(s.classSubjectId)}|${s.dayOfWeek}|${s.startTime}`)
    expect(new Set(teacherKeys).size).toBe(teacherKeys.length)
    // Room uniqueness for the three classes sharing Lab 1.
    const roomKeys = r.slots.filter((s) => s.room).map((s) => `${s.room}|${s.dayOfWeek}|${s.startTime}`)
    expect(new Set(roomKeys).size).toBe(roomKeys.length)
    // Off-grid seeds respected: no suggestion may overlap a teacher's 07:00
    // slot on the same day.
    for (const seed of existingSlots) {
      const overlapping = r.slots.filter((s) => {
        if (teacherKeyOf(s.classSubjectId) !== seed.teacherId) return false
        if (s.dayOfWeek !== seed.dayOfWeek) return false
        return s.startTime < seed.endTime && seed.startTime < s.endTime
      })
      expect(overlapping).toHaveLength(0)
    }
    expect(r.stepsUsed).toBeLessThanOrEqual(200_000)
  })
})
