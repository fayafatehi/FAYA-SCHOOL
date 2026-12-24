import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as feedPOST } from "@/app/api/v1/grades/feed/route"
import { POST as gradesPOST } from "@/app/api/v1/grades/route"

// Review finding R3: the gradebook feed writes one row per source (the best
// published exam attempt, the best graded homework attempt) with a unique
// sourceKey — never into `note`, which families can read. Teachers feed only
// the subjects they teach; PRACTICE exams never feed; stale fed rows of the
// fed subjects are removed; hand-entered grades are never touched; everything
// runs in one transaction, so four concurrent feeds leave exactly one row per
// source.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let teacherA: string
let teacherB: string
let adminId: string
let termId: string
let classRoomId: string
let cs1: string // subject 1, taught by teacher A
let cs2: string // subject 2, taught by teacher B
let exam1Id: string
let hw1Id: string
const students: { id: string; tag: string }[] = []

async function mkStudent(tag: string) {
  const student = await db.student.create({
    data: { schoolId: "school", studentNo: `NO-${tag}`, fullName: `Student ${tag}`, fullNameAr: `Student ${tag}`, gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: classRoomId },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId, academicYearId: "year", status: "ACTIVE" } })
  students.push({ id: student.id, tag })
  return student
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R3 school", nameAr: "R3 school", code: "R3" } })
  const year = await db.academicYear.create({ data: { id: "year", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const term = await db.term.create({ data: { id: "term", academicYearId: year.id, name: "T", nameAr: "T", startDate: DAY, endDate: new Date("2026-12-31"), isActive: true } })
  termId = term.id
  const grade = await db.gradeLevel.create({ data: { schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  classRoomId = room.id

  const mkTeacher = async (no: string) => {
    const userId = await signInAs("TEACHER")
    const employee = await db.employee.create({ data: { schoolId: "school", userId, employeeNo: no, fullName: `T${no}`, position: "Teacher", hireDate: DAY, isTeacher: true } })
    return { userId, employeeId: employee.id }
  }
  const a = await mkTeacher("EA")
  const b = await mkTeacher("EB")
  teacherA = a.userId
  teacherB = b.userId
  adminId = await signInAs("SCHOOL_ADMIN")

  const s1 = await db.subject.create({ data: { id: "s1", schoolId: "school", code: "MATH", name: "Maths", nameAr: "Maths" } })
  const s2 = await db.subject.create({ data: { id: "s2", schoolId: "school", code: "ARAB", name: "Arabic", nameAr: "Arabic" } })
  cs1 = (await db.classSubject.create({ data: { id: "cs1", classRoomId, subjectId: s1.id, teacherId: a.employeeId } })).id
  cs2 = (await db.classSubject.create({ data: { id: "cs2", classRoomId, subjectId: s2.id, teacherId: b.employeeId } })).id

  await mkStudent("A")
  await mkStudent("B")
  await mkStudent("C")

  // Exam 1 (subject 1, teacher A): A has two published attempts — best wins.
  exam1Id = (
    await db.exam.create({
      data: { id: "exam1", schoolId: "school", termId, classRoomId, subjectId: s1.id, title: "Exam 1", examDate: DAY, status: "PUBLISHED", type: "QUIZ", totalScore: 100 },
    })
  ).id
  await db.examResult.create({ data: { examId: exam1Id, studentId: students[0].id, score: 60, published: true, attemptNo: 1 } })
  await db.examResult.create({ data: { examId: exam1Id, studentId: students[0].id, score: 90, published: true, attemptNo: 2 } })
  await db.examResult.create({ data: { examId: exam1Id, studentId: students[1].id, score: 70, published: true } })
  await db.examResult.create({ data: { examId: exam1Id, studentId: students[2].id, score: 40, published: false } }) // unpublished: never feeds

  // A PRACTICE exam (subject 1): published high score that must never feed.
  const practice = await db.exam.create({
    data: { id: "examP", schoolId: "school", termId, classRoomId, subjectId: s1.id, title: "Practice", examDate: DAY, status: "PUBLISHED", type: "PRACTICE", totalScore: 100 },
  })
  await db.examResult.create({ data: { examId: practice.id, studentId: students[0].id, score: 99, published: true } })

  // Exam 2 (subject 2, teacher B): feeds only when management runs the feed.
  const exam2 = await db.exam.create({
    data: { id: "exam2", schoolId: "school", termId, classRoomId, subjectId: s2.id, title: "Exam 2", examDate: DAY, status: "PUBLISHED", type: "MIDTERM", totalScore: 100 },
  })
  await db.examResult.create({ data: { examId: exam2.id, studentId: students[0].id, score: 50, published: true } })

  // Homework 1 (subject 1): A graded 85, B only submitted (not graded yet).
  // Submissions are one row per (assignment, student).
  hw1Id = (
    await db.assignment.create({
      data: { id: "hw1", schoolId: "school", classRoomId, subjectId: s1.id, teacherId: (await db.employee.findUnique({ where: { employeeNo: "EA" } }))!.id, title: "HW 1", dueDate: new Date("2026-12-15") },
    })
  ).id
  await db.submission.create({ data: { assignmentId: hw1Id, studentId: students[0].id, score: 85, status: "GRADED", attemptNo: 2, submittedAt: DAY } })
  await db.submission.create({ data: { assignmentId: hw1Id, studentId: students[1].id, score: null, status: "SUBMITTED", submittedAt: DAY } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const feed = (body: Record<string, unknown>) => call(feedPOST, "/x", { method: "POST", body })

beforeEach(async () => {
  await signInAs("SCHOOL_ADMIN", adminId)
})

it("a teacher feeds only their own subjects, with the best attempts", async () => {
  await signInAs("TEACHER", teacherA)
  const res = await feed({ termId, classRoomId })
  expect(res.status).toBe(201)
  // Subject 1 only: A exam 90 (best of 60/90), B exam 70, A homework 85.
  // B's homework is not graded yet; C's exam result is unpublished.
  expect(res.data.fed).toBe(3)
  // 3 published exam sources were seen (2 subject-1 + 1 subject-2), 1 skipped.
  expect(res.data.exams).toBe(3)
  expect(res.data.homework).toBe(1)

  const rows = await db.gradeRecord.findMany({ where: { termId } })
  expect(rows).toHaveLength(3)
  const byKey = new Map(rows.map((r) => [r.sourceKey, r]))
  expect(byKey.get(`exam:${exam1Id}:${students[0].id}`)?.score).toBe(90)
  expect(byKey.get(`exam:${exam1Id}:${students[1].id}`)?.score).toBe(70)
  expect(byKey.get(`submission:${hw1Id}:${students[0].id}`)?.score).toBe(85)
  // No source in the note families can read, and no rows for subject 2.
  for (const r of rows) {
    expect(r.note).toBeNull()
    expect(r.classSubjectId).toBe(cs1)
    expect(r.note ?? "").not.toContain("fed:")
  }
  // PRACTICE never feeds: student A has no 99 row.
  expect([...byKey.values()].some((r) => r.score === 99)).toBe(false)
})

it("school management feeds the whole class", async () => {
  const res = await feed({ termId, classRoomId })
  expect(res.status).toBe(201)
  expect(res.data.fed).toBe(4) // A 90, B 70, homework A 85, exam2 A 50
  const rows = await db.gradeRecord.findMany({ where: { termId } })
  expect(rows.filter((r) => r.classSubjectId === cs2)).toHaveLength(1)
})

it("four feeds at once leave one row per source, and a second feed adds nothing", async () => {
  const before = await db.gradeRecord.count({ where: { termId } })
  expect(before).toBe(4)
  const results = await Promise.all([feed({ termId, classRoomId }), feed({ termId, classRoomId }), feed({ termId, classRoomId }), feed({ termId, classRoomId })])
  for (const r of results) expect([r.status, r.error?.code]).toEqual([201, undefined])
  const rows = await db.gradeRecord.findMany({ where: { termId } })
  expect(rows.length).toBe(before)
  const keys = rows.filter((r) => r.sourceKey).map((r) => r.sourceKey)
  expect(new Set(keys).size).toBe(keys.length)

  const again = await feed({ termId, classRoomId })
  expect(again.status).toBe(201)
  expect(await db.gradeRecord.count({ where: { termId } })).toBe(before)
})

it("unpublishing a result removes its row on the next feed; hand-entered grades stay", async () => {
  const manual = await db.gradeRecord.create({
    data: { termId, classSubjectId: cs1, studentId: students[2].id, type: "QUIZ", score: 77, maxScore: 100, note: "Teacher note" },
  })
  await db.examResult.updateMany({ where: { examId: exam1Id, studentId: students[1].id }, data: { published: false } })
  const res = await feed({ termId, classRoomId })
  expect(res.status).toBe(201)
  expect(res.data.removed).toBeGreaterThanOrEqual(1)
  expect(await db.gradeRecord.findUnique({ where: { id: manual.id } })).not.toBeNull()
  expect(await db.gradeRecord.count({ where: { sourceKey: `exam:${exam1Id}:${students[1].id}` } })).toBe(0)
  await db.gradeRecord.delete({ where: { id: manual.id } })
  // Restore for any later expectations.
  await db.examResult.updateMany({ where: { examId: exam1Id, studentId: students[1].id }, data: { published: true } })
  await feed({ termId, classRoomId })
})

it("manual grade entry still works beside the feed (same rule)", async () => {
  await signInAs("TEACHER", teacherB)
  const res = await call(gradesPOST, "/x", {
    method: "POST",
    body: { termId, classSubjectId: cs2, type: "QUIZ", items: [{ studentId: students[1].id, score: 65, maxScore: 100 }] },
  })
  expect(res.status).toBe(200)
  // Teacher B cannot enter grades for teacher A's subject.
  const denied = await call(gradesPOST, "/x", {
    method: "POST",
    body: { termId, classSubjectId: cs1, type: "QUIZ", items: [{ studentId: students[1].id, score: 65, maxScore: 100 }] },
  })
  expect(denied.status).toBe(403)
  // And the feed skips subjects they do not teach.
  const fedRes = await feed({ termId, classRoomId })
  expect(fedRes.status).toBe(201)
  expect(fedRes.data.skipped).toBeGreaterThan(0)
})

it("the last score of a subject goes away when its exam is unpublished", async () => {
  await feed({ termId, classRoomId })
  expect(await db.gradeRecord.count({ where: { classSubjectId: cs2, sourceKey: { not: null } } })).toBe(1)
  const manual = await db.gradeRecord.create({ data: { termId, classSubjectId: cs2, studentId: students[2].id, type: "QUIZ", score: 61, maxScore: 100 } })
  await db.examResult.updateMany({ where: { examId: "exam2" }, data: { published: false } })
  // Teacher A's feed must leave teacher B's subject alone.
  await signInAs("TEACHER", teacherA)
  await feed({ termId, classRoomId })
  expect(await db.gradeRecord.count({ where: { classSubjectId: cs2, sourceKey: { not: null } } })).toBe(1)
  await signInAs("TEACHER", teacherB)
  const res = await feed({ termId, classRoomId })
  expect([res.status, res.data.fed, res.data.removed]).toEqual([201, 0, 1])
  expect(await db.gradeRecord.count({ where: { classSubjectId: cs2, sourceKey: { not: null } } })).toBe(0)
  expect(await db.gradeRecord.findUnique({ where: { id: manual.id } })).not.toBeNull()
  // Teacher A's rows are still there too.
  expect(await db.gradeRecord.count({ where: { classSubjectId: cs1, sourceKey: { not: null } } })).toBeGreaterThan(0)
})

it("homework moved to the next term is fed there and leaves the old term", async () => {
  await db.term.create({ data: { id: "term2", academicYearId: "year", name: "T2", nameAr: "T2", startDate: new Date("2027-01-01"), endDate: new Date("2027-05-31") } })
  const key = `submission:${hw1Id}:${students[0].id}`
  await feed({ termId, classRoomId })
  const first = await db.gradeRecord.findUniqueOrThrow({ where: { sourceKey: key } })
  await db.assignment.update({ where: { id: hw1Id }, data: { dueDate: new Date("2027-01-15") } })
  const res = await feed({ termId: "term2", classRoomId })
  expect(res.status).toBe(201)
  const moved = await db.gradeRecord.findMany({ where: { sourceKey: key } })
  expect(moved.map((r) => r.termId)).toEqual(["term2"])
  // It keeps the date it first got, so it does not look like a new grade.
  expect(moved[0].createdAt).toEqual(first.createdAt)
})

it("homework set back to draft is not fed", async () => {
  await db.assignment.update({ where: { id: hw1Id }, data: { status: "DRAFT" } })
  const res = await feed({ termId: "term2", classRoomId })
  expect([res.status, res.data.fed, res.data.removed]).toEqual([201, 0, 1])
})
