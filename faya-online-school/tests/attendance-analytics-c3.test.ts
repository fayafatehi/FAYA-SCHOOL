// C3 — attendance analytics review corrections:
//  1. Dates are handled in the server's LOCAL time (the same convention
//     attendance/sessions saves with): Sunday 1 November stays Sunday 1
//     November whether the server runs on TZ=Asia/Aden or TZ=UTC. Attendance
//     is taken through the API exactly like the screen does. Run this file
//     twice: `TZ=Asia/Aden npx jest tests/attendance-analytics-c3.test.ts`
//     and `TZ=UTC npx jest tests/attendance-analytics-c3.test.ts`.
//  2. A class with no records is listed as "no data" (null) instead of being
//     missing from the table.
//  3. When the previous period has NO sessions, rising absences are empty and
//     the payload says why (previousSessions: 0).
//  4. No raw SQL anywhere — Prisma groupBy only, so PostgreSQL cannot hit
//     'relation "attendancerecord" does not exist'.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as saveSession } from "@/app/api/v1/attendance/sessions/route"
import { GET as analyticsGET } from "@/app/api/v1/analytics/attendance/route"
import { previousPeriod } from "@/lib/attendance-analytics"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let teacherUserId: string
let classA: string // in the teacher's scope, HAS records
let classB: string // in the teacher's scope, NO records
let studentA1: string
let studentB1: string

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "C3 school", nameAr: "مدرسة C3", code: "C3" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: school.id, level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.gradeLevel.create({ data: { id: "g2", schoolId: school.id, level: 2, name: "Grade 2", nameAr: "الصف 2" } }),
    db.academicYear.create({ data: { id: "year", schoolId: school.id, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  teacherUserId = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-teacher", schoolId: school.id, employeeNo: "T1", fullName: "C3 Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherUserId },
  })
  const [a, b] = await Promise.all([
    db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A", homeroomTeacherId: "emp-teacher" } }),
    db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g2", name: "Grade 2 - B", nameAr: "الصف 2 - ب", section: "B", homeroomTeacherId: "emp-teacher" } }),
  ])
  classA = a.id
  classB = b.id
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  await db.classSubject.create({ data: { classRoomId: classA, subjectId: subject.id, teacherId: "emp-teacher" } })

  const mkStudent = async (studentNo: string, classRoomId: string, fullName: string) =>
    db.student.create({
      data: {
        schoolId: school.id,
        studentNo,
        fullName,
        gender: "MALE",
        dateOfBirth: new Date("2012-01-01"),
        currentClassRoomId: classRoomId,
        enrollments: { create: { classRoomId, academicYearId: "year", status: "ACTIVE" } },
      },
    })
  studentA1 = (await mkStudent("FAYA-STU-1101", classA, "Present Pupil")).id
  studentB1 = (await mkStudent("FAYA-STU-1102", classB, "Absent Pupil")).id

  await signInAs("TEACHER", teacherUserId)
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const get = (query = "") => call(analyticsGET, `/x${query}`)

// Attendance taken through the API, exactly the data the screen sends.
const takeAttendance = async (classRoomId: string, date: string, records: { studentId: string; status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED" }[]) => {
  const res = await call(saveSession, "/x", { method: "POST", body: { classRoomId, date, records, note: "" } })
  expect(res.status).toBe(200)
  return res
}

it("C3: a Sunday 1 November session taken through the API shows as Sunday in November (local time)", async () => {
  // 2026-11-01 is a SUNDAY. Saved as local midnight by the API — the old
  // UTC-based analytics missed it (and mislabelled the weekday) when the
  // server ran east of UTC.
  await takeAttendance(classA, "2026-11-01", [{ studentId: studentA1, status: "PRESENT" }])

  const res = await get("?from=2026-11-01&to=2026-11-01")
  expect(res.status).toBe(200)
  const data = res.data as {
    countedSessions: number
    weekdays: { dayOfWeek: number; counts: { records: number }; pct: number | null }[]
    months: { month: string; counts: { records: number } }[]
    classes: { classRoomId: string; counts: { records: number }; pct: number | null }[]
  }
  expect(data.countedSessions).toBe(1)
  // The day itself shows something, and under its correct local weekday.
  expect(data.weekdays).toHaveLength(1)
  expect(data.weekdays[0].dayOfWeek).toBe(0) // Sunday — not Saturday, not empty
  expect(data.weekdays[0].counts.records).toBe(1)
  expect(data.weekdays[0].pct).toBe(100)
  expect(data.months).toHaveLength(1)
  expect(data.months[0].month).toBe("2026-11") // November — not October
  expect(data.months[0].counts.records).toBe(1)
  // The class row is there with the record.
  const classARow = data.classes.find((c) => c.classRoomId === classA)
  expect(classARow?.counts.records).toBe(1)
  expect(classARow?.pct).toBe(100)
})

it("C3: a class with no records is listed as no data, not missing", async () => {
  // classA has the session from the first test; classB has none. The scope
  // covers both classes (the teacher's), so BOTH rows must appear.
  const res = await get("?from=2026-11-01&to=2026-11-30")
  expect(res.status).toBe(200)
  const data = res.data as { classes: { classRoomId: string; counts: { records: number }; pct: number | null }[] }
  expect(data.classes).toHaveLength(2)
  const classARow = data.classes.find((c) => c.classRoomId === classA)
  const classBRow = data.classes.find((c) => c.classRoomId === classB)
  expect(classARow?.counts.records).toBe(1)
  expect(classARow?.pct).not.toBeNull()
  // classB: zero records, "no data" — present in the list with a null pct.
  expect(classBRow).toBeDefined()
  expect(classBRow?.counts.records).toBe(0)
  expect(classBRow?.pct).toBeNull()
})

it("C3: no sessions in the previous period means no rising absences, with the reason", async () => {
  // classB takes attendance twice in December with ABSENT both times — but
  // the previous period (November) has NO session in classB, so there is
  // nothing to compare with and the watchlist must stay empty.
  await takeAttendance(classB, "2026-12-01", [{ studentId: studentB1, status: "ABSENT" }])
  await takeAttendance(classB, "2026-12-02", [{ studentId: studentB1, status: "ABSENT" }])

  const res = await get("?from=2026-12-01&to=2026-12-07")
  expect(res.status).toBe(200)
  const data = res.data as { previousSessions: number; risingAbsences: unknown[]; classes: { classRoomId: string; pct: number | null }[] }
  expect(data.previousSessions).toBe(0)
  // The old code listed the student as "rising" against an empty previous
  // period (0 → 2); the new one refuses to invent a comparison.
  expect(data.risingAbsences).toHaveLength(0)
  // classB row shows the absences with a pct of 0 (that IS data).
  const classBRow = data.classes.find((c) => c.classRoomId === classB)
  expect(classBRow?.pct).toBe(0)
})

it("C3: previousPeriod windows stay inclusive in local time", () => {
  expect(previousPeriod({ from: "2026-12-01", to: "2026-12-07" })).toEqual({ from: "2026-11-24", to: "2026-11-30" })
  expect(previousPeriod({ from: "2026-12-01", to: "2026-12-01" })).toEqual({ from: "2026-11-30", to: "2026-11-30" })
  // A month boundary: March 1 (29-day window) walks back over February.
  expect(previousPeriod({ from: "2026-03-01", to: "2026-03-29" })).toEqual({ from: "2026-01-31", to: "2026-02-28" })
})
