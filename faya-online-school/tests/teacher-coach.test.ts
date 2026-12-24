// FUT-04 batch 2 — the teacher coach. A teacher sees the students of the
// classes they teach (homeroom or class-subject) evaluated with the FUT-06
// signals, detailing the highest-risk ones with their weakest subjects and
// the study-coach suggested first step. Other roles are refused; students of
// other classes never appear.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as teacherCoachGET } from "@/app/api/v1/assistant/teacher-coach/route"
import { buildTeacherCoaching } from "@/lib/teacher-coach"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let studentStruggling: string
let studentHealthy: string
let studentOtherClass: string
let teacherUserId: string
let classA = ""
let classB = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Coach school", nameAr: "مدرسة", code: "C" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: "school", level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const [a, b] = await Promise.all([
    db.classRoom.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } }),
    db.classRoom.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - B", nameAr: "الصف 1 - ب", section: "B" } }),
  ])
  classA = a.id
  classB = b.id

  teacherUserId = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-teacher", schoolId: "school", employeeNo: "T1", fullName: "Coach Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherUserId },
  })
  const subject = await db.subject.create({ data: { schoolId: "school", code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  const classSubject = await db.classSubject.create({ data: { classRoomId: classA, subjectId: subject.id, teacherId: "emp-teacher" } })

  const mk = async (studentNo: string, classRoomId: string, fullName: string) =>
    db.student.create({
      data: { schoolId: "school", studentNo, fullName, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: classRoomId },
    })
  studentStruggling = (await mk("FAYA-STU-C001", classA, "Struggling Kid")).id
  studentHealthy = (await mk("FAYA-STU-C002", classA, "Healthy Kid")).id
  studentOtherClass = (await mk("FAYA-STU-C003", classB, "Other Class Kid")).id

  // The struggling student: failing grades (LOW_GRADES, 20 pts) + near-empty
  // attendance in the last 30 days (ATTENDANCE_LOW, 35 pts) → 55 pts = HIGH,
  // and the study coach maps the signals to an action with a weakest subject.
  const term = await db.term.create({ data: { academicYearId: "year", name: "Term 1", nameAr: "الفصل 1", startDate: DAY, endDate: new Date("2026-12-31"), isActive: true } })
  await db.gradeRecord.create({ data: { termId: term.id, studentId: studentStruggling, classSubjectId: classSubject.id, score: 40, maxScore: 100 } })
  await db.gradeRecord.create({ data: { termId: term.id, studentId: studentHealthy, classSubjectId: classSubject.id, score: 95, maxScore: 100 } })
  for (let i = 1; i <= 4; i++) {
    const session = await db.attendanceSession.create({
      data: { schoolId: "school", classRoomId: classA, date: new Date(Date.now() - i * 86_400_000), status: "SUBMITTED" },
    })
    await db.attendanceRecord.createMany({
      data: [
        { sessionId: session.id, studentId: studentStruggling, status: i === 1 ? "PRESENT" : "ABSENT" },
        { sessionId: session.id, studentId: studentHealthy, status: "PRESENT" },
      ],
    })
  }
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("buildTeacherCoaching (library)", () => {
  it("evaluates everyone given, details only the non-LOW students, worst first", async () => {
    const refs = await db.student.findMany({
      where: { id: { in: [studentStruggling, studentHealthy, studentOtherClass] } },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })
    const res = await buildTeacherCoaching(refs)
    expect(res.evaluated).toBe(3)
    expect(res.students).toHaveLength(1)
    expect(res.students[0].studentId).toBe(studentStruggling)
    expect(res.students[0].level).toBe("HIGH")
    expect(res.students[0].signals.some((s) => s.code === "LOW_GRADES")).toBe(true)
    expect(res.students[0].weakestSubjects[0].avgPct).toBe(40)
    expect(res.students[0].topAction).not.toBeNull()
  })

  it("an all-healthy class says so honestly (empty list, evaluated count kept)", async () => {
    const refs = await db.student.findMany({
      where: { id: studentHealthy },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })
    const res = await buildTeacherCoaching(refs)
    expect(res.evaluated).toBe(1)
    expect(res.students).toHaveLength(0)
  })
})

describe("GET /api/v1/assistant/teacher-coach", () => {
  it("a teacher sees only their own classes' students", async () => {
    await signInAs("TEACHER", teacherUserId)
    const res = await call(teacherCoachGET, "/x")
    expect(res.status).toBe(200)
    const ids = res.data.students.map((s: { studentId: string }) => s.studentId)
    expect(ids).toContain(studentStruggling)
    expect(ids).not.toContain(studentOtherClass)
    expect(res.data.evaluated).toBe(2) // classA only
  })

  it("a teacher without an employee profile is refused", async () => {
    await signInAs("TEACHER")
    expect((await call(teacherCoachGET, "/x")).status).toBe(403)
  })

  it("parents and students are refused", async () => {
    await signInAs("PARENT")
    expect((await call(teacherCoachGET, "/x")).status).toBe(403)
    await signInAs("STUDENT")
    expect((await call(teacherCoachGET, "/x")).status).toBe(403)
  })
})
