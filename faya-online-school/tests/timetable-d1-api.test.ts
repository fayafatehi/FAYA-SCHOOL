// D1 — the full week through the real API: suggest, then save exactly what
// came back. The save clash-checks every slot against the whole school as it
// is right now, so a suggestion with a single clash is refused with 409
// TIMETABLE_CLASH — the review caught 20 such clashes in this exact shape.
// With the fix the suggestion is clash-free and the save answers 200, and
// the rows in the database are clash-free too.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { findTimetableClashes } from "./helpers/timetable-clashes"
import { db } from "@/lib/prisma"
import { POST as suggest } from "@/app/api/v1/timetable/suggest/route"
import { POST as saveSuggestion } from "@/app/api/v1/timetable/save-suggestion/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const PERIODS = Array.from({ length: 6 }, (_, i) => ({
  startTime: `${String(8 + i).padStart(2, "0")}:00`,
  endTime: `${String(8 + i).padStart(2, "0")}:45`,
}))

let schoolId: string
const classIds: string[] = []
const csIds: string[] = []

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "D1 school", nameAr: "مدرسة D1", code: "D1" } })
  schoolId = school.id
  await db.gradeLevel.create({ data: { id: "g1", schoolId, level: 1, name: "Grade 1", nameAr: "الصف 1" } })
  await db.academicYear.create({
    data: { id: "year", schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true },
  })
  // 6 teachers, 6 classes, 6 subjects — 36 class subjects, teacher (c+s)%6.
  const teacherIds = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      db.employee.create({
        data: { schoolId, employeeNo: `T${i + 1}`, fullName: `Teacher ${i + 1}`, fullNameAr: `معلم ${i + 1}`, position: "Teacher", hireDate: DAY, isTeacher: true },
      }).then((e) => e.id)
    )
  )
  const subjectIds = await Promise.all(
    ["Mathematics", "Arabic", "Science", "English", "History", "Art"].map((name, i) =>
      db.subject.create({ data: { schoolId, code: `S${i}`, name, nameAr: `مادة ${i + 1}` } }).then((s) => s.id)
    )
  )
  for (let c = 0; c < 6; c++) {
    const room = await db.classRoom.create({
      data: { schoolId, academicYearId: "year", gradeLevelId: "g1", name: `Grade 1 - ${String.fromCharCode(65 + c)}`, nameAr: `الصف 1 - ${String.fromCharCode(65 + c)}`, section: String.fromCharCode(65 + c) },
    })
    classIds.push(room.id)
  }
  for (let c = 0; c < 6; c++) {
    for (let s = 0; s < 6; s++) {
      const cs = await db.classSubject.create({ data: { classRoomId: classIds[c], subjectId: subjectIds[s], teacherId: teacherIds[(c + s) % 6] } })
      csIds.push(cs.id)
    }
  }

  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("D1: the full week through the API — suggest, then save exactly what came back, 200", async () => {
  const sug = await call(suggest, "/x", {
    method: "POST",
    body: {
      classRoomIds: classIds,
      days: [0, 1, 2, 3, 4],
      periods: PERIODS,
      requirements: csIds.map((classSubjectId) => ({ classSubjectId, lessonsPerWeek: 5, room: "" })),
    },
  })
  expect(sug.status).toBe(200)
  const data = sug.data as {
    slots: { classRoomId: string; classSubjectId: string; dayOfWeek: number; startTime: string; endTime: string; room: string | null }[]
    unplaced: { classSubjectId: string; wanted: number; placed: number }[]
    signature: string
  }
  expect(data.slots).toHaveLength(180)
  expect(data.unplaced).toHaveLength(0)

  // The teacher of every suggested slot, from the real class subjects.
  const csRows = await db.classSubject.findMany()
  const teacherByCs = new Map(csRows.map((cs) => [cs.id, cs.teacherId]))
  expect(findTimetableClashes(data.slots, (csid) => teacherByCs.get(csid) ?? null)).toEqual([])

  // Exactly what the screen posts back — the suggest answer untouched.
  const res = await call(saveSuggestion, "/x", {
    method: "POST",
    body: { slots: data.slots, signature: data.signature, classRoomIds: classIds },
  })
  expect(res.status).toBe(200)
  expect((res.data as { saved: number }).saved).toBe(180)

  // The saved rows are clash-free as well.
  const rows = await db.timetableSlot.findMany()
  expect(rows).toHaveLength(180)
  expect(
    findTimetableClashes(
      rows.map((r) => ({
        classRoomId: r.classRoomId,
        classSubjectId: r.classSubjectId,
        dayOfWeek: r.dayOfWeek,
        startTime: r.startTime,
        endTime: r.endTime,
        room: r.room,
      })),
      (csid) => teacherByCs.get(csid) ?? null
    )
  ).toEqual([])
})
