// Task 13 — saving a timetable suggestion. One transaction: the chosen
// classes' slots are replaced, every new slot is clash-checked against the
// school's timetable as it is right now (classes, teachers, rooms — also of
// classes that were not chosen), and the suggestion's signature must still
// match. Two saves at the same moment take turns; the loser answers 409 and
// nothing is half-saved.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { timetableSignature } from "@/app/api/v1/timetable/suggest/route"
import { POST as saveSuggestion } from "@/app/api/v1/timetable/save-suggestion/route"
import { POST as suggest } from "@/app/api/v1/timetable/suggest/route"
import { POST as addSlot } from "@/app/api/v1/timetable/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let schoolId: string
let teacherId: string
let otherTeacherId: string
let classA: string // chosen (re-planned)
let classB: string // chosen (re-planned)
let classC: string // NOT chosen — its timetable holds
let csA1: string // Mathematics in classA, teacherId
let csB1: string // Mathematics in classB, teacherId (SAME teacher: clash material)
let csB2: string // Arabic in classB, otherTeacherId
let csC1: string // Physics in classC, teacherId

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "TT school", nameAr: "TT school", code: "T" } })
  schoolId = school.id
  const t1 = await db.employee.create({ data: { schoolId, employeeNo: "T1", fullName: "Teacher One", position: "Teacher", hireDate: DAY, isTeacher: true } })
  const t2 = await db.employee.create({ data: { schoolId, employeeNo: "T2", fullName: "Teacher Two", position: "Teacher", hireDate: DAY, isTeacher: true } })
  teacherId = t1.id
  otherTeacherId = t2.id
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId, level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.gradeLevel.create({ data: { id: "g2", schoolId, level: 2, name: "Grade 2", nameAr: "الصف 2" } }),
    db.academicYear.create({ data: { id: "year", schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const [a, b, c] = await Promise.all([
    db.classRoom.create({ data: { schoolId, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } }),
    db.classRoom.create({ data: { schoolId, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - B", nameAr: "الصف 1 - ب", section: "B" } }),
    db.classRoom.create({ data: { schoolId, academicYearId: "year", gradeLevelId: "g2", name: "Grade 2 - A", nameAr: "الصف 2 - أ", section: "A" } }),
  ])
  classA = a.id
  classB = b.id
  classC = c.id
  const subj1 = await db.subject.create({ data: { schoolId, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  const subj2 = await db.subject.create({ data: { schoolId, code: "AR", name: "Arabic", nameAr: "اللغة العربية" } })
  const subj3 = await db.subject.create({ data: { schoolId, code: "PH", name: "Physics", nameAr: "الفيزياء" } })
  const [a1, b1, b2, c1] = await Promise.all([
    db.classSubject.create({ data: { classRoomId: classA, subjectId: subj1.id, teacherId } }),
    db.classSubject.create({ data: { classRoomId: classB, subjectId: subj1.id, teacherId } }),
    db.classSubject.create({ data: { classRoomId: classB, subjectId: subj2.id, teacherId: otherTeacherId } }),
    db.classSubject.create({ data: { classRoomId: classC, subjectId: subj3.id, teacherId } }),
  ])
  csA1 = a1.id
  csB1 = b1.id
  csB2 = b2.id
  csC1 = c1.id

  // classC (not chosen) already has the shared teacher on Sunday 08:00-08:45.
  await db.timetableSlot.create({ data: { classRoomId: classC, classSubjectId: csC1, dayOfWeek: 0, startTime: "08:00", endTime: "08:45", room: "Lab 2" } })
  // classA has an old slot that the suggestion will replace.
  await db.timetableSlot.create({ data: { classRoomId: classA, classSubjectId: csA1, dayOfWeek: 2, startTime: "08:00", endTime: "08:45", room: null } })

  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const signature = async () =>
  timetableSignature(
    (await db.timetableSlot.findMany({ where: { classRoomId: { in: [classA, classB] } } })).map((s) => ({
      classRoomId: s.classRoomId,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      classSubjectId: s.classSubjectId,
      room: s.room,
    }))
  )

const CLASSES = () => [classA, classB]

const save = (slots: unknown, sig?: string, classRoomIds?: string[]) =>
  call(saveSuggestion, "/x", {
    method: "POST",
    body: { slots, signature: sig ?? "stale", classRoomIds: classRoomIds ?? CLASSES() },
  })

it("saves the suggestion in one transaction: chosen classes replaced, others untouched", async () => {
  const slots = [
    { classRoomId: classA, classSubjectId: csA1, dayOfWeek: 3, startTime: "08:00", endTime: "08:45" },
    { classRoomId: classB, classSubjectId: csB2, dayOfWeek: 4, startTime: "09:50", endTime: "10:35" },
  ]
  const res = await save(slots, await signature())
  expect(res.status).toBe(200)
  expect((res.data as { saved: number }).saved).toBe(2)

  const aSlots = await db.timetableSlot.findMany({ where: { classRoomId: classA } })
  const bSlots = await db.timetableSlot.findMany({ where: { classRoomId: classB } })
  const cSlots = await db.timetableSlot.findMany({ where: { classRoomId: classC } })
  expect(aSlots).toHaveLength(1)
  expect(aSlots[0].dayOfWeek).toBe(3) // the old Monday slot is replaced
  expect(bSlots).toHaveLength(1)
  expect(cSlots).toHaveLength(1) // untouched
  expect(cSlots[0].startTime).toBe("08:00")
})

it("refuses with a clear clash when the suggestion hits a class that was not chosen", async () => {
  // The shared teacher already teaches classC on Sunday 08:00 (kept above).
  const slots = [{ classRoomId: classA, classSubjectId: csA1, dayOfWeek: 0, startTime: "08:00", endTime: "08:45" }]
  const res = await save(slots, await signature())
  expect(res.status).toBe(409)
  expect((res.error as { code: string }).code).toBe("TIMETABLE_CLASH")
  expect((res.error as { message: string }).message).toMatch(/teacher/i)
  // Nothing was saved: classA keeps its previous single slot.
  expect(await db.timetableSlot.count({ where: { classRoomId: classA } })).toBe(1)
})

it("refuses when the timetable changed since the suggestion (wrong signature)", async () => {
  const slots = [{ classRoomId: classA, classSubjectId: csA1, dayOfWeek: 1, startTime: "10:45", endTime: "11:30" }]
  const res = await save(slots, "v1:deadbeef:0")
  expect(res.status).toBe(409)
  expect((res.error as { code: string }).code).toBe("TIMETABLE_CHANGED")
  expect(await db.timetableSlot.count({ where: { classRoomId: classA } })).toBe(1)
})

it("two saves at the same moment take turns: one wins, the loser answers 409", async () => {
  // Reset both chosen classes to empty so the two batches are independent.
  await db.timetableSlot.deleteMany({ where: { classRoomId: { in: [classA, classB] } } })
  const sig = await signature()
  expect(sig).toBe(await signature())

  const batch1 = [
    { classRoomId: classA, classSubjectId: csA1, dayOfWeek: 0, startTime: "08:55", endTime: "09:40" },
    { classRoomId: classB, classSubjectId: csB2, dayOfWeek: 0, startTime: "09:50", endTime: "10:35" },
  ]
  const batch2 = [
    { classRoomId: classA, classSubjectId: csA1, dayOfWeek: 0, startTime: "09:50", endTime: "10:35" },
    { classRoomId: classB, classSubjectId: csB1, dayOfWeek: 0, startTime: "08:55", endTime: "09:40" },
  ]
  // Same signature for both: whoever saves second sees the winner's slots and
  // must refuse instead of half-applying.
  const [r1, r2] = await Promise.all([save(batch1, sig), save(batch2, sig)])
  const statuses = [r1.status, r2.status].sort()
  expect(statuses).toEqual([200, 409])

  // The winner's batches are exactly in place, nothing half-applied.
  const aSlots = await db.timetableSlot.findMany({ where: { classRoomId: classA } })
  const bSlots = await db.timetableSlot.findMany({ where: { classRoomId: classB } })
  const winner = r1.status === 200 ? batch1 : batch2
  expect(aSlots).toHaveLength(winner.filter((s) => s.classRoomId === classA).length)
  expect(bSlots).toHaveLength(winner.filter((s) => s.classRoomId === classB).length)
  const winnerA = winner.find((s) => s.classRoomId === classA)!
  expect(aSlots[0].startTime).toBe(winnerA.startTime)
})

// C1 — the screen sends the suggest answer back untouched, and suggest answers
// room: null for subjects without a room. Save must accept null, not refuse
// the whole suggestion with 422 (that made the Save button never work).
it("C1: the screen's exact handshake — suggest answers room null, save accepts it", async () => {
  await db.timetableSlot.deleteMany({ where: { classRoomId: { in: [classA, classB] } } })
  const sug = await call(suggest, "/x", {
    method: "POST",
    body: {
      classRoomIds: CLASSES(),
      days: [0, 1, 2, 3, 4],
      periods: [
        { startTime: "08:00", endTime: "08:45" },
        { startTime: "08:55", endTime: "09:40" },
      ],
      requirements: [
        { classSubjectId: csA1, lessonsPerWeek: 2, room: "" },
        { classSubjectId: csB2, lessonsPerWeek: 1, room: "" },
      ],
    },
  })
  expect(sug.status).toBe(200)
  const slots = (sug.data as { slots: { room: string | null }[] }).slots
  expect(slots.length).toBeGreaterThan(0)
  expect(slots.every((s) => s.room === null)).toBe(true)

  // Exactly what the screen posts back — slots untouched, room still null.
  const res = await save(slots, (sug.data as { signature: string }).signature)
  expect(res.status).toBe(200)
  expect((res.data as { saved: number }).saved).toBe(slots.length)
})

// C1 — a suggestion that placed nothing used to answer 200 and delete the
// chosen classes' whole timetable. It must be refused and save nothing.
it("C1: saving an empty suggestion answers 422 and keeps the existing timetable", async () => {
  const before = await db.timetableSlot.count()
  expect(before).toBeGreaterThan(0)
  const res = await save([], await signature())
  expect(res.status).toBe(422)
  expect(await db.timetableSlot.count()).toBe(before)
})

// C1 — POST /api/v1/timetable used to check conflicts against rows WITHOUT
// teacherId (it stayed nested in classSubject), so the same teacher could be
// booked in two classes at the same time.
it("C1: a manual add refuses a teacher who already teaches at that time", async () => {
  // The shared teacher teaches classC on Thursday 10:45-11:30.
  await db.timetableSlot.create({
    data: { classRoomId: classC, classSubjectId: csC1, dayOfWeek: 4, startTime: "10:45", endTime: "11:30" },
  })
  // The same teacher for classA, overlapping 11:00-11:30 — must be refused.
  const res = await call(addSlot, "/x", {
    method: "POST",
    body: {
      classRoomId: classA,
      classSubjectId: csA1,
      dayOfWeek: 4,
      startTime: "11:00",
      endTime: "11:45",
      room: "",
    },
  })
  expect(res.status).toBe(409)
  expect((res.error as { message: string }).message).toMatch(/teacher/i)
  // classA has no new slot from this attempt.
  const aSlots = await db.timetableSlot.findMany({ where: { classRoomId: classA } })
  expect(aSlots.every((s) => s.dayOfWeek !== 4 || s.startTime !== "11:00")).toBe(true)
  await db.timetableSlot.deleteMany({ where: { classRoomId: classC, dayOfWeek: 4, startTime: "10:45" } })
})

// C1 — save-suggestion and a manual add fired at the same moment: one wins,
// the loser answers 409, and the timetable is never half-applied. On
// PostgreSQL both used to succeed because the transactions read the same
// pre-state; Serializable + nextReference makes them take turns.
it("C1: save-suggestion and a manual add at the same moment take turns", async () => {
  await db.timetableSlot.deleteMany({ where: { classRoomId: { in: [classA, classB] } } })
  const sig = await signature()
  const slot = { classRoomId: classA, classSubjectId: csA1, dayOfWeek: 0, startTime: "09:50", endTime: "10:35" }
  const [rSave, rAdd] = await Promise.all([
    save([slot], sig),
    call(addSlot, "/x", {
      method: "POST",
      body: { ...slot, room: "" },
    }),
  ])
  const statuses = [rSave.status, rAdd.status]
  expect(statuses.filter((s) => s === 200 || s === 201)).toHaveLength(1)
  expect(statuses).toContain(409)
  // Exactly one row lands in classA — the winner's.
  const aSlots = await db.timetableSlot.findMany({ where: { classRoomId: classA } })
  expect(aSlots).toHaveLength(1)
})
