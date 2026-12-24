import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { BATCH_SIZE, computeEarlyWarningRows, loadAdminScopeStudents } from "@/lib/early-warning-server"
import { GET as earlyWarningGET } from "@/app/api/v1/analytics/early-warning/route"
import { POST as notifyPOST } from "@/app/api/v1/analytics/early-warning/notify/route"
import { GET as coachGET } from "@/app/api/v1/assistant/study-coach/route"

// Every active student is checked, however many there are, and families never
// receive the risk level or the score behind it.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const COUNT = BATCH_SIZE * 2 + 5

let adminId: string, teacherId: string, studentUserId: string, parentUserId: string
let lastId: string

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.term.create({ data: { id: "t", academicYearId: "y", name: "T", nameAr: "T", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })
  await db.subject.create({ data: { id: "s", schoolId: "school", code: "M", name: "Maths", nameAr: "Maths" } })
  teacherId = await signInAs("TEACHER")
  const employee = await db.employee.create({ data: { schoolId: "school", userId: teacherId, employeeNo: "E", fullName: "T", position: "T", hireDate: DAY, isTeacher: true } })
  await db.classSubject.create({ data: { id: "cs", classRoomId: "room", subjectId: "s", teacherId: employee.id } })
  studentUserId = await signInAs("STUDENT")
  parentUserId = await signInAs("PARENT")
  adminId = await signInAs("SCHOOL_ADMIN")

  const no = (i: number) => `S-${String(i).padStart(4, "0")}`
  await db.student.createMany({
    data: Array.from({ length: COUNT }, (_, i) => ({ id: no(i), schoolId: "school", studentNo: no(i), fullName: no(i), gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room" })),
  })
  await db.student.create({ data: { schoolId: "school", studentNo: "LEFT", fullName: "LEFT", gender: "MALE", dateOfBirth: DAY, status: "WITHDRAWN" } })

  // Only the very last student is in trouble: absent and with low grades.
  lastId = no(COUNT - 1)
  const session = await db.attendanceSession.create({ data: { schoolId: "school", classRoomId: "room", date: new Date() } })
  await db.attendanceRecord.create({ data: { sessionId: session.id, studentId: lastId, status: "ABSENT" } })
  await db.gradeRecord.create({ data: { termId: "t", studentId: lastId, classSubjectId: "cs", type: "QUIZ", score: 20, maxScore: 100 } })
  await db.student.update({ where: { id: lastId }, data: { userId: studentUserId } })
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "P", phone: "1" } })
  await db.studentGuardian.create({ data: { studentId: lastId, guardianId: guardian.id } })
  await db.enrollment.create({ data: { studentId: lastId, classRoomId: "room", academicYearId: "y" } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("checks every active student for the dashboard, strongest signal first", async () => {
  const { rows, summary } = await computeEarlyWarningRows(await loadAdminScopeStudents())
  expect(summary).toEqual({ total: COUNT, high: 1, medium: 0, low: COUNT - 1 })
  expect([rows[0].studentId, rows[0].level]).toEqual([lastId, "HIGH"])
  expect(new Set(rows.map((r) => r.studentId)).size).toBe(COUNT)
})

it("sends the alert for a student far down the list", async () => {
  await signInAs("SCHOOL_ADMIN", adminId)
  const res = await call(notifyPOST, "/x", { method: "POST" })
  expect([res.data.highRiskCount, res.data.notifiedStudentNos]).toEqual([1, [lastId]])
})

it("gives risk levels to staff only", async () => {
  await signInAs("SCHOOL_ADMIN", adminId)
  expect((await call(earlyWarningGET, "/x")).data.summary.total).toBe(COUNT)
  await signInAs("TEACHER", teacherId)
  expect((await call(earlyWarningGET, "/x")).data.students[0].level).toBe("HIGH")
  for (const [role, id] of [["STUDENT", studentUserId], ["PARENT", parentUserId]]) {
    await signInAs(role, id)
    const res = await call(earlyWarningGET, "/x")
    expect(res.status).toBe(403)
    expect(res.data).toBeUndefined()
  }
})

it("gives families next steps without the level or the score", async () => {
  for (const [role, id] of [["STUDENT", studentUserId], ["PARENT", parentUserId]]) {
    await signInAs(role, id)
    const res = await call(coachGET, "/x")
    expect(res.status).toBe(200)
    const [card] = res.data.students
    expect(card.actions.length).toBeGreaterThan(0)
    expect(Object.keys(card)).not.toEqual(expect.arrayContaining(["level"]))
    expect(res.text).not.toMatch(/"(level|score|points|threshold|signals|summary)"|HIGH|MEDIUM/)
  }

  // One small thing to do reads the same as many, so the words don't give the
  // level away either.
  const headline = async () => (await call(coachGET, "/x")).data.students[0].headline
  const before = await headline()
  await db.attendanceRecord.deleteMany({ where: { studentId: lastId } })
  expect((await computeEarlyWarningRows((await loadAdminScopeStudents()).slice(-1))).rows[0].level).toBe("LOW")
  expect(await headline()).toBe(before)
})
