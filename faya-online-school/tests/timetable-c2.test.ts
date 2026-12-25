// C2 — timetable rules review corrections:
//  1. A greedy full week is repaired by moving placed lessons (6 classes,
//     6 teachers, 30 lessons each: the old engine left 150 of 180 placed).
//  2. 0 lessons a week means 0.
//  3. Lesson times that overlap or repeat are refused (422).
//  4. A subject is never put twice on one day while another day has a free
//     time for it.
//  5. Lessons of classes from academic years that are not active are ignored
//     in suggest, save-suggestion and the manual add.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { suggestTimetable, type SuggestPeriod } from "@/lib/timetable-suggest"
import { timetableSignature } from "@/app/api/v1/timetable/suggest/route"
import { POST as suggest } from "@/app/api/v1/timetable/suggest/route"
import { POST as addSlot } from "@/app/api/v1/timetable/route"
import { POST as saveSuggestion } from "@/app/api/v1/timetable/save-suggestion/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let schoolId: string
let classA: string // active year — the class being planned
let classOld: string // INACTIVE year — its lessons must be ignored
let csA1: string

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "C2 school", nameAr: "مدرسة C2", code: "C2" } })
  schoolId = school.id
  const t1 = await db.employee.create({
    data: { schoolId, employeeNo: "T1", fullName: "Teacher One", fullNameAr: "معلم واحد", position: "Teacher", hireDate: DAY, isTeacher: true },
  })
  await db.gradeLevel.create({ data: { id: "g1", schoolId, level: 1, name: "Grade 1", nameAr: "الصف 1" } })
  await db.academicYear.create({
    data: { id: "yearActive", schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true },
  })
  await db.academicYear.create({
    data: { id: "yearOld", schoolId, name: "2025-2026", nameAr: "2025-2026", startDate: new Date("2025-08-30"), endDate: new Date("2026-05-30"), isActive: false },
  })
  const a = await db.classRoom.create({
    data: { schoolId, academicYearId: "yearActive", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" },
  })
  const o = await db.classRoom.create({
    data: { schoolId, academicYearId: "yearOld", gradeLevelId: "g1", name: "Old Year - A", nameAr: "العام القديم - أ", section: "A" },
  })
  classA = a.id
  classOld = o.id
  const subj = await db.subject.create({ data: { schoolId, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  const cs = await db.classSubject.create({ data: { classRoomId: classA, subjectId: subj.id, teacherId: t1.id } })
  csA1 = cs.id
  const csOld = await db.classSubject.create({ data: { classRoomId: classOld, subjectId: subj.id, teacherId: t1.id } })
  // The old year's class teaches at Sunday 08:00-08:45 — same teacher.
  await db.timetableSlot.create({
    data: { classRoomId: classOld, classSubjectId: csOld.id, dayOfWeek: 0, startTime: "08:00", endTime: "08:45" },
  })

  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const SIX_PERIODS: SuggestPeriod[] = Array.from({ length: 6 }, (_, i) => ({
  startTime: `${String(8 + i).padStart(2, "0")}:00`,
  endTime: `${String(8 + i).padStart(2, "0")}:45`,
}))

it("C2: a solvable full week is repaired — 6 classes, 6 teachers, 30 lessons each (180/180)", () => {
  const classIds = Array.from({ length: 6 }, (_, i) => `C${i}`)
  const teacherIds = Array.from({ length: 6 }, (_, i) => `T${i}`)
  const requirements = classIds.flatMap((c) =>
    teacherIds.map((t) => ({
      classSubjectId: `CS-${c}-${t}`,
      classRoomId: c,
      subjectName: `S-${c}-${t}`,
      teacherId: t,
      lessonsPerWeek: 5,
      room: null,
    }))
  )
  const result = suggestTimetable({
    classRoomIds: classIds,
    days: [0, 1, 2, 3, 4],
    periods: SIX_PERIODS,
    requirements,
    existingSlots: [],
  })
  expect(result.slots).toHaveLength(180)
  expect(result.unplaced).toHaveLength(0)
  // Deterministic: a second run gives the same answer.
  const again = suggestTimetable({
    classRoomIds: classIds,
    days: [0, 1, 2, 3, 4],
    periods: SIX_PERIODS,
    requirements,
    existingSlots: [],
  })
  expect(again.slots).toEqual(result.slots)
  // The subject rule: 5 lessons per subject over 5 days — never twice on one
  // day while another day has a free time for it.
  const perSubjectDay = new Map<string, number>()
  for (const s of result.slots) {
    const k = `${s.classSubjectId}|${s.dayOfWeek}`
    perSubjectDay.set(k, (perSubjectDay.get(k) ?? 0) + 1)
  }
  for (const [, count] of perSubjectDay) {
    expect(count).toBeLessThanOrEqual(1)
  }
})

it("C2: 0 lessons a week means 0, not the subject default", () => {
  const result = suggestTimetable({
    classRoomIds: ["C1"],
    days: [0, 1, 2, 3, 4],
    periods: [{ startTime: "08:00", endTime: "08:45" }],
    requirements: [
      { classSubjectId: "CS-1", classRoomId: "C1", subjectName: "Zero", teacherId: null, lessonsPerWeek: 0, room: null },
      { classSubjectId: "CS-2", classRoomId: "C1", subjectName: "One", teacherId: null, lessonsPerWeek: 1, room: null },
    ],
    existingSlots: [],
  })
  expect(result.slots).toHaveLength(1)
  expect(result.slots[0].classSubjectId).toBe("CS-2")
  expect(result.unplaced).toHaveLength(0) // 0 wanted, 0 placed — not "unplaced"
})

it("C2: the suggest API refuses overlapping or repeated lesson times with 422", async () => {
  const base = {
    classRoomIds: [classA],
    days: [0, 1, 2, 3, 4],
    requirements: [{ classSubjectId: csA1, lessonsPerWeek: 1, room: "" }],
  }
  const overlapping = await call(suggest, "/x", {
    method: "POST",
    body: { ...base, periods: [{ startTime: "08:00", endTime: "08:45" }, { startTime: "08:30", endTime: "09:15" }] },
  })
  expect(overlapping.status).toBe(422)

  const repeated = await call(suggest, "/x", {
    method: "POST",
    body: { ...base, periods: [{ startTime: "08:00", endTime: "08:45" }, { startTime: "08:00", endTime: "08:45" }] },
  })
  expect(repeated.status).toBe(422)

  // Touching times are fine: the next lesson starts when the previous ends.
  const touching = await call(suggest, "/x", {
    method: "POST",
    body: { ...base, periods: [{ startTime: "08:00", endTime: "08:45" }, { startTime: "08:45", endTime: "09:30" }] },
  })
  expect(touching.status).toBe(200)
})

it("C2: suggest ignores lessons of classes from academic years that are not active", async () => {
  // The old year's class (same teacher) occupies Sunday 08:00 — the only
  // day and period offered, so the suggestion must still place the teacher
  // there instead of answering "no free slot".
  const res = await call(suggest, "/x", {
    method: "POST",
    body: {
      classRoomIds: [classA],
      days: [0],
      periods: [{ startTime: "08:00", endTime: "08:45" }],
      requirements: [{ classSubjectId: csA1, lessonsPerWeek: 1, room: "" }],
    },
  })
  expect(res.status).toBe(200)
  const data = res.data as { slots: { classRoomId: string; dayOfWeek: number; startTime: string }[]; unplaced: unknown[] }
  expect(data.unplaced).toHaveLength(0)
  expect(data.slots).toHaveLength(1)
  expect(data.slots[0].classRoomId).toBe(classA)
  expect(data.slots[0].dayOfWeek).toBe(0)
  expect(data.slots[0].startTime).toBe("08:00")
})

it("C2: the manual add ignores lessons of classes from academic years that are not active", async () => {
  // Same teacher, same time as the old year's slot — must succeed now.
  const res = await call(addSlot, "/x", {
    method: "POST",
    body: { classRoomId: classA, classSubjectId: csA1, dayOfWeek: 0, startTime: "08:00", endTime: "08:45", room: "" },
  })
  expect(res.status).toBe(201)
  await db.timetableSlot.deleteMany({ where: { classRoomId: classA } })
})

it("C2: save-suggestion ignores lessons of classes from academic years that are not active", async () => {
  const signatureOf = (slots: { classRoomId: string; dayOfWeek: number; startTime: string; endTime: string; classSubjectId: string; room: string | null }[]) =>
    timetableSignature(slots)
  const current = await db.timetableSlot.findMany({ where: { classRoomId: classA } })
  const sig = signatureOf(
    current.map((s) => ({
      classRoomId: s.classRoomId,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      classSubjectId: s.classSubjectId,
      room: s.room,
    }))
  )
  // The saved slot sits on the old year's Sunday 08:00 — not a clash anymore.
  const res = await call(saveSuggestion, "/x", {
    method: "POST",
    body: {
      slots: [{ classRoomId: classA, classSubjectId: csA1, dayOfWeek: 0, startTime: "08:00", endTime: "08:45", room: null }],
      signature: sig,
      classRoomIds: [classA],
    },
  })
  expect(res.status).toBe(200)
  expect((res.data as { saved: number }).saved).toBe(1)
})
