// C6 — the submission guard for practice quizzes. The signed token carries the
// quiz id, every attempt row stores it, (quizId, questionId) is unique, a
// plain second hand-in answers 409, handing the same quiz in again with the
// answers it showed marks it learned, a third hand-in answers 409, and two
// submissions at the same moment take turns: one 200, one 409.

import { createTestDatabase, headersMock, jsonRequest, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { GET as getQuiz } from "@/app/api/v1/assistant/practice-quiz/route"
import { POST as submitQuiz } from "@/app/api/v1/assistant/practice-quiz/submit/route"

jest.setTimeout(60_000)

const now = new Date()
let studentUser = ""
let studentId = ""
const q: Record<string, string> = {}

/** Fresh attempts are not due yet — make the student's questions due again
 * (and clear the learned flag) so a quiz can be generated at all. */
async function makeDue(): Promise<void> {
  await db.practiceQuizAttempt.updateMany({
    where: { studentId },
    data: { submittedAt: new Date(Date.now() - 4 * 24 * 3600_000), learned: false },
  })
}

/** Generate a quiz for the signed-in student and return the API payload. */
async function generate(): Promise<{ quizId: string | null; quizToken: string | null; questions: { id: string }[] }> {
  const res = await getQuiz(jsonRequest("/api/v1/assistant/practice-quiz"))
  expect(res.status).toBe(200)
  return (await res.json()).data
}

async function submit(
  quizToken: string | null,
  answers: Record<string, string>,
  handInAgain?: boolean
): Promise<{ status: number; body: { ok?: boolean; data?: { learned?: boolean; stored?: number }; error?: { code: string } } }> {
  const res = await submitQuiz(
    jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken, answers, ...(handInAgain === undefined ? {} : { handInAgain }) })
  )
  return { status: res.status, body: await res.json() }
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "A", nameAr: "A", code: "A" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: now, endDate: now, isActive: true } })
  const term = await db.term.create({ data: { academicYearId: year.id, name: "T", nameAr: "T", startDate: now, endDate: now } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const classRoom = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const math = await db.subject.create({ data: { schoolId: school.id, code: "MATH", name: "MATH", nameAr: "MATH" } })
  const teacherUser = await signInAs("TEACHER")
  const teacher = await db.employee.create({
    data: { schoolId: school.id, userId: teacherUser, employeeNo: "E1", fullName: "Teacher", position: "Teacher", hireDate: now, isTeacher: true },
  })
  await db.classSubject.create({ data: { classRoomId: classRoom.id, subjectId: math.id, teacherId: teacher.id } })

  studentUser = await signInAs("STUDENT")
  studentId = (
    await db.student.create({
      data: { schoolId: school.id, userId: studentUser, studentNo: "S1", fullName: "Student", gender: "FEMALE", dateOfBirth: now, currentClassRoomId: classRoom.id },
    })
  ).id

  for (const key of ["c6q1", "c6q2", "c6q3"]) {
    const row = await db.questionBank.create({
      data: { schoolId: school.id, subjectId: math.id, type: "MCQ", text: key, options: JSON.stringify(["wrong", "right"]), correctAnswer: "1", practiceAllowed: true },
    })
    q[key] = row.id
  }
  await db.exam.create({
    data: { schoolId: school.id, termId: term.id, classRoomId: classRoom.id, subjectId: math.id, title: "Locked exam", examDate: now, status: "DRAFT", questions: { create: [] } },
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("C6 — the submission guard", () => {
  it("the first hand-in stores the token's quiz id and the chosen answers", async () => {
    await signInAs("STUDENT", studentUser)
    const quiz = await generate()
    expect(quiz.quizId).toEqual(expect.any(String))
    expect(quiz.questions.map((x) => x.id).sort()).toEqual([q.c6q1, q.c6q2, q.c6q3].sort())

    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    const { status, body } = await submit(quiz.quizToken, answers)
    expect(status).toBe(200)
    expect(body.data).toMatchObject({ learned: false, stored: 3 })

    const rows = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! } })
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.quizId === quiz.quizId)).toBe(true)
    expect(rows.every((r) => r.answer === "0")).toBe(true)
    expect(rows.every((r) => !r.learned)).toBe(true)
  })

  it("a plain second hand-in answers 409 and stores nothing more", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()
    const quiz = await generate()
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    expect((await submit(quiz.quizToken, answers)).status).toBe(200)

    const again = await submit(quiz.quizToken, answers)
    expect(again.status).toBe(409)
    expect(again.body.error?.code).toBe("QUIZ_ALREADY_SUBMITTED")
    expect(await db.practiceQuizAttempt.count({ where: { studentId, quizId: quiz.quizId! } })).toBe(3)
  })

  it("handing it in again with the answers it showed marks it learned", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()
    const quiz = await generate()
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    expect((await submit(quiz.quizToken, answers)).status).toBe(200)

    const again = await submit(quiz.quizToken, answers, true)
    expect(again.status).toBe(200)
    expect(again.body.data).toMatchObject({ learned: true, stored: 0 })

    const rows = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! } })
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.learned)).toBe(true)

    // A third hand-in — learned quizzes are closed, with or without the flag.
    expect((await submit(quiz.quizToken, answers)).status).toBe(409)
    expect((await submit(quiz.quizToken, answers, true)).status).toBe(409)
  })

  it("handing it in again with different answers answers 409 and does not learn", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()
    const quiz = await generate()
    const firstId = quiz.questions[0].id
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    expect((await submit(quiz.quizToken, answers)).status).toBe(200)

    const changed = { ...answers, [firstId]: "1" }
    const again = await submit(quiz.quizToken, changed, true)
    expect(again.status).toBe(409)
    expect(again.body.error?.code).toBe("QUIZ_ALREADY_SUBMITTED")
    expect((await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! } })).every((r) => !r.learned)).toBe(true)
  })

  it("two submissions at the same moment take turns: one 200, the others 409", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()
    const quiz = await generate()
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))

    const results = await Promise.all([submit(quiz.quizToken, answers), submit(quiz.quizToken, answers), submit(quiz.quizToken, answers)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])

    const rows = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! } })
    expect(rows).toHaveLength(3)
    expect(new Set(rows.map((r) => r.questionId))).toEqual(new Set(quiz.questions.map((x) => x.id)))
  })

  it("the same questions in a NEW quiz can be handed in (a different quiz id is a different quiz)", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()

    const quiz = await generate()
    expect(quiz.questions).toHaveLength(3)
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "1"]))
    const { status, body } = await submit(quiz.quizToken, answers)
    expect(status).toBe(200)
    expect(body.data).toMatchObject({ learned: false, stored: 3 })

    expect(await db.practiceQuizAttempt.count({ where: { studentId, quizId: quiz.quizId! } })).toBe(3)
    // Older quizzes keep their rows: a different quiz id never collides.
    expect(await db.practiceQuizAttempt.count({ where: { studentId, quizId: { not: quiz.quizId! } } })).toBeGreaterThan(0)
  })
})
