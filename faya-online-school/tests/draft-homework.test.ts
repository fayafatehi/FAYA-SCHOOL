import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { GET as assignmentsGET } from "@/app/api/v1/assignments/route"
import { POST as submissionPOST } from "@/app/api/v1/assignments/[id]/submissions/route"
import { GET as summaryGET } from "@/app/api/v1/portal/summary/route"
import { GET as earlyWarningGET } from "@/app/api/v1/analytics/early-warning/route"
import { GET as coachGET } from "@/app/api/v1/assistant/study-coach/route"

// Review finding R7: DRAFT homework is invisible to families. Students and
// parents never see it in the assignments list, the portal summary or the
// study coach, and a submission to a draft assignment is refused. Teachers
// and admins still see their drafts to finish them.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
// Relative, so the test still works next year: the pages show homework due from now on.
const FUTURE = new Date(Date.now() + 30 * 86_400_000)

let draftId: string
let publishedId: string
let studentUserId: string
let parentUserId: string
let adminId: string
let classRoomId: string

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Draft school", nameAr: "Draft school", code: "D" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: FUTURE, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  classRoomId = room.id
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "M", name: "Maths", nameAr: "Maths" } })
  const cs = await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject.id } })
  const teacherUserId = await signInAs("TEACHER")
  const employee = await db.employee.create({ data: { schoolId: school.id, userId: teacherUserId, employeeNo: "E1", fullName: "Teacher", position: "Teacher", hireDate: DAY, isTeacher: true } })

  // One student with a login, linked to a parent with a login.
  studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId: school.id, userId: studentUserId, studentNo: "NO-D", fullName: "Draft Student", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: year.id, status: "ACTIVE" } })
  parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Parent D", phone: "+967700000009" } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })

  // A weak grade so the study coach builds a card with upcoming homework.
  await db.gradeRecord.create({ data: { termId: (await db.term.create({ data: { academicYearId: year.id, name: "T", nameAr: "T", startDate: DAY, endDate: FUTURE, isActive: true } })).id, studentId: student.id, classSubjectId: cs.id, type: "QUIZ", score: 20, maxScore: 100 } })

  const draft = await db.assignment.create({
    data: { schoolId: school.id, classRoomId: room.id, subjectId: subject.id, teacherId: employee.id, title: "ZZDRAFT Homework", dueDate: FUTURE, status: "DRAFT" },
  })
  draftId = draft.id
  const published = await db.assignment.create({
    data: { schoolId: school.id, classRoomId: room.id, subjectId: subject.id, teacherId: employee.id, title: "Published homework", dueDate: FUTURE, status: "PUBLISHED" },
  })
  publishedId = published.id
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const assignments = () => call(assignmentsGET, "/x")

it("a student sees only published homework, never the draft", async () => {
  await signInAs("STUDENT", studentUserId)
  const res = await assignments()
  expect(res.status).toBe(200)
  const titles = (res.data.items as { title: string; status: string }[]).map((i) => i.title)
  expect(titles).toContain("Published homework")
  expect(titles).not.toContain("ZZDRAFT Homework")
})

it("a parent sees only published homework, never the draft", async () => {
  await signInAs("PARENT", parentUserId)
  const res = await assignments()
  expect(res.status).toBe(200)
  const titles = (res.data.items as { title: string }[]).map((i) => i.title)
  expect(titles).toContain("Published homework")
  expect(titles).not.toContain("ZZDRAFT Homework")
})

it("staff still see their drafts to finish them", async () => {
  await signInAs("SCHOOL_ADMIN", adminId)
  const res = await assignments()
  const titles = (res.data.items as { title: string }[]).map((i) => i.title)
  expect(titles).toContain("ZZDRAFT Homework")
})

it("the student's portal summary leaves out the draft", async () => {
  await signInAs("STUDENT", studentUserId)
  const res = await call(summaryGET, "/x")
  expect(res.status).toBe(200)
  const text = JSON.stringify(res.data)
  expect(text).toContain("Published homework")
  expect(text).not.toContain("ZZDRAFT Homework")
})

it("the parent's portal summary leaves out the draft", async () => {
  await signInAs("PARENT", parentUserId)
  const res = await call(summaryGET, "/x")
  expect(res.status).toBe(200)
  const text = JSON.stringify(res.data)
  expect(text).toContain("Published homework")
  expect(text).not.toContain("ZZDRAFT Homework")
})

it("the study coach never suggests the draft", async () => {
  await signInAs("STUDENT", studentUserId)
  const res = await call(coachGET, "/x")
  expect(res.status).toBe(200)
  const text = JSON.stringify(res.data)
  expect(text).not.toContain("ZZDRAFT Homework")
})

it("a submission to the draft is refused; the published one accepts", async () => {
  await signInAs("STUDENT", studentUserId)
  const draftForm = new FormData()
  draftForm.set("content", "Trying to submit early")
  const draftRes = await submissionPOST(new Request("http://localhost/x", { method: "POST", body: draftForm }), {
    params: Promise.resolve({ id: draftId }),
  })
  expect(draftRes.status).toBe(422)
  expect((await draftRes.json()).error.code).toBe("VALIDATION_ERROR")

  const okForm = new FormData()
  okForm.set("content", "My finished work")
  const okRes = await submissionPOST(new Request("http://localhost/x", { method: "POST", body: okForm }), {
    params: Promise.resolve({ id: publishedId }),
  })
  expect(okRes.status).toBe(200)
  const body = await okRes.json()
  expect(body.data.submittedAt).toBeTruthy()
})

it("classRoomId remains a straight filter for staff drafts", async () => {
  await signInAs("SCHOOL_ADMIN", adminId)
  const res = await call(assignmentsGET, `/x?classRoomId=${classRoomId}`)
  const titles = (res.data.items as { title: string }[]).map((i) => i.title)
  expect(titles).toContain("ZZDRAFT Homework")
})

it("a draft whose due date has passed never counts as missing homework", async () => {
  await db.assignment.update({ where: { id: draftId }, data: { dueDate: new Date(Date.now() - 5 * 86_400_000) } })
  const missing = /OVERDUE_ASSIGNMENTS|MISSING_SUBMISSIONS/
  await signInAs("SCHOOL_ADMIN", adminId)
  const staff = await call(earlyWarningGET, "/x")
  expect(staff.data.summary.total).toBe(1)
  expect(staff.text).not.toMatch(missing)
  await signInAs("STUDENT", studentUserId)
  expect((await call(coachGET, "/x")).text).not.toMatch(missing)

  // The same homework, once published, does count.
  await db.assignment.update({ where: { id: draftId }, data: { status: "PUBLISHED" } })
  expect((await call(coachGET, "/x")).text).toMatch(missing)
  await db.assignment.update({ where: { id: draftId }, data: { status: "DRAFT", dueDate: FUTURE } })
})
