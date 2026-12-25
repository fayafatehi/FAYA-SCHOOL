// D1 — the suggestion engine must never book the same class, teacher or room
// twice. Testing lesson counts alone hid 20 teacher clashes in a full week
// (180/180 placed, 20 of them in two places at once). Every suggestion here
// goes through tests/helpers/timetable-clashes.ts — one independent checker:
//
//  1. The full week (6 classes × 6 teachers, 180 lessons): placed count AND
//     zero clashes AND determinism AND the subject-day rule.
//  2. 240 made-up schools from a fixed seed (mulberry32, no dependency):
//     every suggestion is clash-free, every placed lesson sits on the offered
//     grid, and every wanted lesson is placed or honestly reported. Half the
//     schools have classes that are NOT being planned — their teachers and
//     rooms hold against the suggestion.

import { suggestTimetable, type SuggestInput, type SuggestPeriod, type SuggestRequirement } from "@/lib/timetable-suggest"
import { findTimetableClashes } from "./helpers/timetable-clashes"

const SIX_PERIODS: SuggestPeriod[] = Array.from({ length: 6 }, (_, i) => ({
  startTime: `${String(8 + i).padStart(2, "0")}:00`,
  endTime: `${String(8 + i).padStart(2, "0")}:45`,
}))

/** Deterministic PRNG (mulberry32) — the made-up schools are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface MadeUpSchool {
  input: SuggestInput
  teacherOf: (classSubjectId: string) => string | null
}

function makeMadeUpSchool(index: number, withUnplanned: boolean): MadeUpSchool {
  const rng = mulberry32(0xd1000 + index * 7919 + (withUnplanned ? 101 : 0))
  const days = [0, 1, 2, 3, 4]
  const periodCount = 4 + Math.floor(rng() * 3) // 4..6 periods a day
  const periods: SuggestPeriod[] = Array.from({ length: periodCount }, (_, i) => ({
    startTime: `${String(8 + i).padStart(2, "0")}:00`,
    endTime: `${String(8 + i).padStart(2, "0")}:45`,
  }))
  const classCount = 2 + Math.floor(rng() * 7) // 2..8 classes
  const teacherCount = Math.max(2, Math.ceil(classCount * 1.3))
  const roomCount = Math.max(2, Math.ceil(classCount / 2))
  const prefix = `S${index}`
  const classRoomIds = Array.from({ length: classCount }, (_, c) => `${prefix}-C${c}`)
  const teacherLoad = new Array<number>(teacherCount).fill(0)
  const roomLoad = new Array<number>(roomCount).fill(0)
  const requirements: SuggestRequirement[] = []
  const teacherById = new Map<string, string>()

  for (let c = 0; c < classCount; c++) {
    const subjectCount = 3 + Math.floor(rng() * 4) // 3..6 subjects a class
    for (let s = 0; s < subjectCount; s++) {
      const classSubjectId = `${prefix}-CS${c}-${s}`
      const lessons = 2 + Math.floor(rng() * 4) // 2..5 lessons a week
      // Least-loaded teacher; rng breaks ties (deterministic sequence).
      let pick = 0
      for (let t = 1; t < teacherCount; t++) {
        if (teacherLoad[t] < teacherLoad[pick] || (teacherLoad[t] === teacherLoad[pick] && rng() < 0.5)) pick = t
      }
      const teacherId = `${prefix}-T${pick}`
      teacherLoad[pick] += lessons
      teacherById.set(classSubjectId, teacherId)
      let room: string | null = null
      if (rng() < 0.25) {
        let rp = 0
        for (let r = 1; r < roomCount; r++) {
          if (roomLoad[r] < roomLoad[rp] || (roomLoad[r] === roomLoad[rp] && rng() < 0.5)) rp = r
        }
        room = `${prefix}-R${rp}`
        roomLoad[rp] += lessons
      }
      requirements.push({
        classSubjectId,
        classRoomId: classRoomIds[c],
        subjectName: `Subject ${c}-${s}`,
        teacherId,
        lessonsPerWeek: lessons,
        room,
      })
    }
  }

  const existingSlots: SuggestInput["existingSlots"] = []
  if (withUnplanned) {
    // Classes that are NOT being planned already hold lessons on the same
    // grid, plus one off-grid range per class. Their teachers and rooms must
    // hold against every suggestion.
    const otherCount = 1 + Math.floor(rng() * 3) // 1..3 unplanned classes
    for (let o = 0; o < otherCount; o++) {
      const lessons = 3 + Math.floor(rng() * 6) // 3..8 existing slots
      for (let k = 0; k < lessons; k++) {
        const day = days[Math.floor(rng() * days.length)]
        const pi = Math.floor(rng() * periodCount)
        existingSlots.push({
          classRoomId: `${prefix}-X${o}`,
          dayOfWeek: day,
          startTime: periods[pi].startTime,
          endTime: periods[pi].endTime,
          teacherId: `${prefix}-T${Math.floor(rng() * teacherCount)}`,
          room: rng() < 0.3 ? `${prefix}-R${Math.floor(rng() * roomCount)}` : null,
          classSubjectId: `${prefix}-XS${o}-${k}`,
        })
      }
      existingSlots.push({
        classRoomId: `${prefix}-X${o}`,
        dayOfWeek: days[Math.floor(rng() * days.length)],
        startTime: "07:30",
        endTime: "08:10", // off-grid: overlaps the 08:00 period
        teacherId: `${prefix}-T${Math.floor(rng() * teacherCount)}`,
        room: null,
        classSubjectId: `${prefix}-XG${o}`,
      })
    }
  }

  return {
    input: {
      classRoomIds,
      days,
      periods,
      requirements,
      existingSlots,
      maxSteps: 300_000,
    },
    teacherOf: (classSubjectId) => teacherById.get(classSubjectId) ?? null,
  }
}

describe("D1 timetable clashes", () => {
  it("full week 6 classes × 6 teachers: 180/180, no clashes, deterministic, subject never twice a day", () => {
    const classIds = Array.from({ length: 6 }, (_, i) => `W-C${i}`)
    const teacherIds = Array.from({ length: 6 }, (_, i) => `W-T${i}`)
    const requirements: SuggestRequirement[] = classIds.flatMap((c, ci) =>
      teacherIds.map((t, ti) => ({
        classSubjectId: `W-CS-${ci}-${ti}`,
        classRoomId: c,
        subjectName: `W-S-${ci}-${ti}`,
        teacherId: t,
        lessonsPerWeek: 5,
        room: null,
      }))
    )
    const input: SuggestInput = {
      classRoomIds: classIds,
      days: [0, 1, 2, 3, 4],
      periods: SIX_PERIODS,
      requirements,
      existingSlots: [],
      maxSteps: 200_000,
    }
    const result = suggestTimetable(input)
    expect(result.slots).toHaveLength(180)
    expect(result.unplaced).toHaveLength(0)
    // The core: not one class, teacher or room twice at the same time.
    expect(findTimetableClashes(result.slots, (csid) => requirements.find((q) => q.classSubjectId === csid)?.teacherId ?? null)).toEqual([])
    // Deterministic: a second run gives the same answer.
    expect(suggestTimetable(input).slots).toEqual(result.slots)
    // The subject rule: 5 lessons per subject over 5 days — never twice on
    // one day while another day has a free time for it.
    const perSubjectDay = new Map<string, number>()
    for (const s of result.slots) {
      const k = `${s.classSubjectId}|${s.dayOfWeek}`
      perSubjectDay.set(k, (perSubjectDay.get(k) ?? 0) + 1)
    }
    for (const [, count] of perSubjectDay) expect(count).toBeLessThanOrEqual(1)
  })

  it("240 made-up schools from a fixed seed: every suggestion is clash-free (half with unplanned classes)", () => {
    const SCHOOLS = 240
    let placedTotal = 0
    let demandedTotal = 0
    let schoolsWithUnplaced = 0
    let schoolsWithUnplannedClasses = 0
    let clashCheckerCalls = 0

    for (let i = 0; i < SCHOOLS; i++) {
      const withUnplanned = i % 2 === 0 // exactly half have unplanned classes
      if (withUnplanned) schoolsWithUnplannedClasses++
      const school = makeMadeUpSchool(i, withUnplanned)
      const result = suggestTimetable(school.input)
      clashCheckerCalls++

      // 1. The core: no class, teacher or room twice — also against the
      //    existing lessons of classes that are not being planned.
      const clashes = findTimetableClashes(result.slots, school.teacherOf, school.input.existingSlots)
      expect(clashes).toEqual([])

      // 2. Every placed lesson sits on the offered grid.
      for (const s of result.slots) {
        expect(school.input.days).toContain(s.dayOfWeek)
        expect(school.input.periods.some((p) => p.startTime === s.startTime && p.endTime === s.endTime)).toBe(true)
      }

      // 3. Honest bookkeeping: every wanted lesson is placed or reported.
      for (const r of school.input.requirements) {
        const placedN = result.slots.filter((s) => s.classSubjectId === r.classSubjectId).length
        const u = result.unplaced.find((x) => x.classSubjectId === r.classSubjectId)
        if (u) {
          expect(placedN).toBe(u.placed)
          expect(u.wanted).toBe(r.lessonsPerWeek)
          expect(placedN).toBeLessThan(r.lessonsPerWeek)
        } else {
          expect(placedN).toBe(r.lessonsPerWeek)
        }
      }

      placedTotal += result.slots.length
      demandedTotal += school.input.requirements.reduce((n, r) => n + r.lessonsPerWeek, 0)
      if (result.unplaced.length > 0) schoolsWithUnplaced++
    }

    // The schools are real work, not empty rounds.
    expect(clashCheckerCalls).toBe(SCHOOLS)
    expect(schoolsWithUnplannedClasses).toBe(SCHOOLS / 2)
    expect(placedTotal).toBeGreaterThan(10_000)
    // Quality floor: with balanced loads the engine still places nearly
    // everything across the whole batch.
    expect(placedTotal / demandedTotal).toBeGreaterThan(0.9)
    // And it does not give up wholesale: only a minority of schools has a
    // lesson it could not place (measured 57 of 240 on this fixed seed —
    // mostly schools whose unplanned classes hold a loaded teacher).
    expect(schoolsWithUnplaced).toBeLessThan(SCHOOLS / 4)
  })
})
