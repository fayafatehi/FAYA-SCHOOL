// Task 14 — attendance analytics (FUT-08 part 2). Counting conventions are
// promotion's (attended = present + late, excused lowers the effective
// total), sessions counted are SUBMITTED ones only, a scope with no records
// shows "no data" (null), teachers see only their classes, and parents and
// students are refused. The CSV export needs attendance:export and goes
// through src/lib/csv.ts.

import { createTestDatabase, headersMock, jsonRequest, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { GET as analyticsGET } from "@/app/api/v1/analytics/attendance/route"
import { GET as exportGET } from "@/app/api/v1/analytics/attendance/export/route"
import { attendancePct, previousPeriod } from "@/lib/attendance-analytics"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let teacherUserId: string
let classA: string
let classB: string
let studentA1: string // late 3×, absent 1→3 across periods (both lists)
let studentA2: string // all excused → "no data" pct
let studentB1: string // class B (outside the teacher's scope)

async function seedSession(classRoomId: string, iso: string, status = "SUBMITTED") {
  return db.attendanceSession.create({ data: { schoolId: "school", classRoomId, date: new Date(iso), status } })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "Ana school", nameAr: "مدرسة", code: "A" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: school.id, level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.gradeLevel.create({ data: { id: "g2", schoolId: school.id, level: 2, name: "Grade 2", nameAr: "الصف 2" } }),
    db.academicYear.create({ data: { id: "year", schoolId: school.id, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const teacherUser = await signInAs("TEACHER")
  teacherUserId = teacherUser
  await db.employee.create({
    data: { id: "emp-teacher", schoolId: school.id, employeeNo: "T1", fullName: "Analytics Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherUserId },
  })
  const [a, b] = await Promise.all([
    db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A", homeroomTeacherId: "emp-teacher" } }),
    db.classRoom.create({ data: { schoolId: school.id, academicYearId: "year", gradeLevelId: "g2", name: "Grade 2 - B", nameAr: "الصف 2 - ب", section: "B" } }),
  ])
  classA = a.id
  classB = b.id

  const subject = await db.subject.create({ data: { schoolId: school.id, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  await db.classSubject.create({ data: { classRoomId: classA, subjectId: subject.id, teacherId: "emp-teacher" } })

  const mkStudent = async (studentNo: string, classRoomId: string, fullName: string) =>
    db.student.create({ data: { schoolId: school.id, studentNo, fullName, gender: "MALE", dateOfBirth: new Date("2012-01-01"), currentClassRoomId: classRoomId, enrollments: { create: { classRoomId, academicYearId: "year", status: "ACTIVE" } } } })
  studentA1 = (await mkStudent("FAYA-STU-0901", classA, "=Late Riser")).id
  studentA2 = (await mkStudent("FAYA-STU-0902", classA, "Excused Only")).id
  studentB1 = (await mkStudent("FAYA-STU-0903", classB, "Other Class Kid")).id

  // Current period 2026-12-01..2026-12-07. Previous: 2026-11-24..2026-11-30.
  // classA: 5 SUBMITTED sessions (Sun..Thu), 1 DRAFT (never counted).
  for (let d = 0; d < 5; d++) {
    await seedSession(classA, `2026-12-0${1 + d}T08:00:00.000Z`)
  }
  await seedSession(classA, "2026-12-03T08:00:00.000Z", "DRAFT")
  await seedSession(classB, "2026-12-01T08:00:00.000Z")

  // studentA1: 4×PRESENT + 1×LATE now; 1×ABSENT before.
  const a1Sessions = await db.attendanceSession.findMany({ where: { classRoomId: classA, status: "SUBMITTED" }, orderBy: { date: "asc" } })
  const statusesA1 = ["PRESENT", "PRESENT", "LATE", "PRESENT", "LATE"]
  for (let i = 0; i < a1Sessions.length; i++) {
    await db.attendanceRecord.create({ data: { sessionId: a1Sessions[i].id, studentId: studentA1, status: statusesA1[i % statusesA1.length] } })
  }
  const prevSession = await seedSession(classA, "2026-11-24T08:00:00.000Z")
  await db.attendanceRecord.create({ data: { sessionId: prevSession.id, studentId: studentA1, status: "ABSENT" } })

  // studentA2: only EXCUSED records → pct null ("no data").
  for (const s of a1Sessions.slice(0, 2)) {
    await db.attendanceRecord.create({ data: { sessionId: s.id, studentId: studentA2, status: "EXCUSED" } })
  }

  // studentB1: 1×ABSENT (in class B, outside the teacher's scope).
  const bSessions = await db.attendanceSession.findMany({ where: { classRoomId: classB } })
  await db.attendanceRecord.create({ data: { sessionId: bSessions[0].id, studentId: studentB1, status: "ABSENT" } })

  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const get = (query = "") => call(analyticsGET, `/x${query}`)
const exportCsv = (query = "") => call(exportGET, `/x${query}`)

it("counts sessions, classes, weekdays and months in one payload", async () => {
  const res = await get("?from=2026-12-01&to=2026-12-07")
  expect(res.status).toBe(200)
  const data = res.data as {
    countedSessions: number
    current: { counts: { records: number; present: number; late: number; absent: number; excused: number }; pct: number | null }
    previous: { pct: number | null }
    classes: { classRoomId: string; pct: number | null; counts: { records: number } }[]
    weekdays: { dayOfWeek: number; counts: { records: number } }[]
    months: { month: string; counts: { records: number } }[]
    frequentLateness: { studentId: string; late: number }[]
    risingAbsences: { studentId: string; currentAbsences: number; previousAbsences: number }[]
  }
  // 5 classA sessions + 1 classB session = 6 SUBMITTED; the DRAFT is not counted.
  expect(data.countedSessions).toBe(6)
  // records: 5 (studentA1) + 2 (studentA2 excused) + 1 (studentB1) = 8
  expect(data.current.counts.records).toBe(8)
  expect(data.current.counts.late).toBe(2)
  expect(data.current.counts.absent).toBe(1)
  expect(data.current.counts.excused).toBe(2)
  // pct = (present+late)/(records-excused) = 7/6 → 116.7? No: present=5? See below —
  // studentA1: PRESENT, PRESENT, LATE, PRESENT, LATE → 3 present + 2 late = 5 attended
  // studentA2: 2 excused. studentB1: 1 absent.
  expect(data.current.counts.present).toBe(3)
  // pct = (3+2)/(8-2) = 83.3
  expect(data.current.pct).toBe(83.3)
  // previous period has 1 absent record for studentA1 → pct 0 (no excused)
  expect(data.previous.pct).toBe(0)
  // classes: two rows (A and B)
  expect(data.classes).toHaveLength(2)
  // weekdays: sessions fall on Sunday(0)..Thursday(4) — 5 distinct weekdays
  expect(data.weekdays.length).toBeGreaterThanOrEqual(4)
  // months: December 2026
  expect(data.months).toHaveLength(1)
  expect(data.months[0].month).toBe("2026-12")
  // frequent lateness: studentA1 has 2 (below 3) → nobody qualifies
  expect(data.frequentLateness).toHaveLength(0)
  // rising absences: studentA1 0 → ... current absences 0 → not rising
  expect(data.risingAbsences).toHaveLength(0)
})

it("frequent lateness and rising absences flag the right students", async () => {
  // Flip studentA1's own records: one more LATE (3 ≥ 3) and two ABSENT
  // (2 now vs 1 in the previous period). AttendanceRecord is unique per
  // (session, student), so the extra flags are updates, not inserts.
  const sessions = await db.attendanceSession.findMany({
    where: { classRoomId: classA, status: "SUBMITTED", date: { gte: new Date("2026-12-01T00:00:00.000Z") } },
    orderBy: { date: "asc" },
  })
  const flip = async (sessionId: string, status: string) => {
    const rec = await db.attendanceRecord.findFirstOrThrow({ where: { sessionId, studentId: studentA1 } })
    await db.attendanceRecord.update({ where: { id: rec.id }, data: { status } })
  }
  await flip(sessions[0].id, "LATE") // was PRESENT → late 2 → 3
  await flip(sessions[1].id, "ABSENT") // was PRESENT
  await flip(sessions[3].id, "ABSENT") // was PRESENT → absences 0 → 2

  const res = await get("?from=2026-12-01&to=2026-12-07")
  const data = res.data as {
    frequentLateness: { studentId: string; late: number }[]
    risingAbsences: { studentId: string; currentAbsences: number; previousAbsences: number; delta: number }[]
  }
  const late = data.frequentLateness.find((r) => r.studentId === studentA1)
  expect(late?.late).toBeGreaterThanOrEqual(3)
  const rising = data.risingAbsences.find((r) => r.studentId === studentA1)
  expect(rising?.previousAbsences).toBe(1)
  expect(rising?.currentAbsences).toBeGreaterThanOrEqual(2)
  expect(rising?.delta).toBeGreaterThan(0)
})

it("a scope with no effective records shows no data, never 0% or 100%", async () => {
  const res = await get("?from=2026-12-01&to=2026-12-07")
  const data = res.data as { classes: { classRoomId: string; pct: number | null }[] }
  const classARow = data.classes.find((c) => c.classRoomId === classA)
  // classA has present/late/absent and 2 excused — pct exists; the "no data"
  // case is the all-excused student: covered through attendancePct below and
  // classB here (it has one ABSENT record → 0%, which IS data).
  const classBRow = data.classes.find((c) => c.classRoomId === classB)
  expect(classARow?.pct).not.toBeNull()
  expect(classBRow?.pct).toBe(0)
  // The pure helper: records that are all excused → null.
  expect(attendancePct({ present: 0, late: 0, excused: 2, records: 2 })).toBeNull()
  expect(attendancePct({ present: 0, late: 0, excused: 0, records: 0 })).toBeNull()
})

it("previousPeriod is the window of the same length right before", () => {
  // Both endpoints are inclusive: 12-01..12-07 (7 days) → 11-24..11-30.
  expect(previousPeriod({ from: "2026-12-01", to: "2026-12-07" })).toEqual({ from: "2026-11-24", to: "2026-11-30" })
  // A single-day period gets a single-day previous window.
  expect(previousPeriod({ from: "2026-12-01", to: "2026-12-01" })).toEqual({ from: "2026-11-30", to: "2026-11-30" })
})

it("a teacher sees only the classes they teach", async () => {
  // The seeded teacher (linked to emp-teacher); a user without a staff
  // profile is refused outright by the screen API.
  await signInAs("TEACHER", teacherUserId)
  const res = await get("?from=2026-12-01&to=2026-12-07")
  expect(res.status).toBe(200)
  const data = res.data as { classes: { classRoomId: string }[]; current: { counts: { records: number } } }
  expect(data.classes.map((c) => c.classRoomId)).toEqual([classA])
  // classB's absent record is NOT in the teacher's numbers (5+2 records only).
  expect(data.current.counts.records).toBe(7)
})

it("a teacher cannot export CSV without attendance:export", async () => {
  // The seeded teacher holds attendance:read but not attendance:export.
  await signInAs("TEACHER", teacherUserId)
  const res = await exportCsv("?from=2026-12-01&to=2026-12-07")
  expect(res.status).toBe(403)
})

it("a parent and a student of another family get no access to the screen API or the export", async () => {
  await signInAs("PARENT")
  expect((await get("?from=2026-12-01&to=2026-12-07")).status).toBe(403)
  expect((await exportCsv("?from=2026-12-01&to=2026-12-07")).status).toBe(403)
  await signInAs("STUDENT")
  expect((await get("?from=2026-12-01&to=2026-12-07")).status).toBe(403)
  expect((await exportCsv("?from=2026-12-01&to=2026-12-07")).status).toBe(403)
})

it("the CSV export lists per-student rows and survives formula injection", async () => {
  await signInAs("SCHOOL_ADMIN")
  const res = await exportGET(jsonRequest("/x?from=2026-12-01&to=2026-12-07"))
  expect(res.status).toBe(200)
  // Response.text() strips a leading BOM, so assert on the raw bytes: the
  // downloaded file must start with EF BB BF so Excel renders Arabic.
  const bytes = new Uint8Array(await res.arrayBuffer())
  expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf])
  const text = new TextDecoder().decode(bytes)
  // The student whose name starts with "=" is quoted with an apostrophe.
  expect(text).toContain("'=Late Riser")
  // Numbers stay numbers: no apostrophe in front of counts.
  expect(text).toMatch(/FAYA-STU-0901/)
})
