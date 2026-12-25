// D2 — a quiz can be handed in ONCE. The signed token carries the quiz id,
// every attempt row stores it, (quizId, questionId) is unique. Every second
// hand-in — the same answers or different ones, with or without the old
// handInAgain flag — answers 409 and changes nothing. The old "hand it in
// again to mark it learned" path let a student send five wrong answers
// twice and count all five learned. Many students handing in at the same
// moment all get saved (nextReference reruns the Serializable transaction
// on a conflict), and a second hand-in still answers 409.

import { createTestDatabase, headersMock, jsonRequest, removeTestDatabase, signInAs, withSession } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { signSession } from "@/lib/auth/session"
import { GET as getQuiz } from "@/app/api/v1/assistant/practice-quiz/route"
import { POST as submitQuiz } from "@/app/api/v1/assistant/practice-quiz/submit/route"

jest.setTimeout(180_000)

const now = new Date()
let studentUser = ""
let studentId = ""
let roleStudentId = ""
const q: Record<string, string> = {}

/** Fresh attempts are not due yet — backdate them so a quiz can be generated. */
async function makeDue(): Promise<void> {
  await db.practiceQuizAttempt.updateMany({
    where: { studentId },
    data: { submittedAt: new Date(Date.now() - 4 * 24 * 3600_000) },
  })
}

/** Generate a quiz for the signed-in student and return the API payload. */
async function generate(): Promise<{ quizId: string | null; quizToken: string | null; questions: { id: string }[] }> {
  const res = await getQuiz(jsonRequest("/api/v1/assistant/practice-quiz"))
  expect(res.status).toBe(200)
  return (await res.json()).data
}

/** Submits exactly what the screen sends: { quizToken, answers }. */
async function submit(
  quizToken: string | null,
  answers: Record<string, string>
): Promise<{ status: number; body: { ok?: boolean; data?: { stored?: number; learned?: unknown }; error?: { code: string } } }> {
  const res = await submitQuiz(jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken, answers }))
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
  roleStudentId = (await db.role.findUniqueOrThrow({ where: { key: "STUDENT" } })).id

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

describe("D2 — a quiz is handed in once", () => {
  it("the first hand-in stores the token's quiz id and carries no learned flag", async () => {
    await signInAs("STUDENT", studentUser)
    const quiz = await generate()
    expect(quiz.quizId).toEqual(expect.any(String))
    expect(quiz.questions.map((x) => x.id).sort()).toEqual([q.c6q1, q.c6q2, q.c6q3].sort())

    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    const { status, body } = await submit(quiz.quizToken, answers)
    expect(status).toBe(200)
    expect(body.data).toMatchObject({ stored: 3 })
    // The learned concept is gone from the answer entirely.
    expect("learned" in (body.data ?? {})).toBe(false)

    const rows = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! } })
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.quizId === quiz.quizId)).toBe(true)
    expect(new Set(rows.map((r) => r.questionId))).toEqual(new Set([q.c6q1, q.c6q2, q.c6q3]))
  })

  it("a second hand-in with the SAME answers answers 409 and changes nothing — even with handInAgain", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()
    const quiz = await generate()
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    expect((await submit(quiz.quizToken, answers)).status).toBe(200)
    const before = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! }, orderBy: { questionId: "asc" } })

    // Same answers again (the screen never sends handInAgain — the dead flag
    // is sent anyway to prove it cannot reopen the quiz).
    const again = await submitQuiz(
      jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken: quiz.quizToken, answers, handInAgain: true })
    )
    expect(again.status).toBe(409)
    expect((await again.json()).error?.code).toBe("QUIZ_ALREADY_SUBMITTED")

    // And a plain second hand-in without the flag: 409 as well.
    expect((await submit(quiz.quizToken, answers)).status).toBe(409)

    const after = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! }, orderBy: { questionId: "asc" } })
    expect(after).toHaveLength(before.length)
    expect(after.map((r) => [r.questionId, r.correct, r.submittedAt.getTime()])).toEqual(
      before.map((r) => [r.questionId, r.correct, r.submittedAt.getTime()])
    )
  })

  it("a second hand-in with DIFFERENT answers answers 409 and changes nothing", async () => {
    await signInAs("STUDENT", studentUser)
    await makeDue()
    const quiz = await generate()
    const firstId = quiz.questions[0].id
    const answers = Object.fromEntries(quiz.questions.map((x) => [x.id, "0"]))
    expect((await submit(quiz.quizToken, answers)).status).toBe(200)
    const before = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! }, orderBy: { questionId: "asc" } })

    const changed = { ...answers, [firstId]: "1" }
    const again = await submit(quiz.quizToken, changed)
    expect(again.status).toBe(409)
    expect(again.body.error?.code).toBe("QUIZ_ALREADY_SUBMITTED")

    const after = await db.practiceQuizAttempt.findMany({ where: { studentId, quizId: quiz.quizId! }, orderBy: { questionId: "asc" } })
    expect(after.map((r) => [r.questionId, r.correct, r.submittedAt.getTime()])).toEqual(
      before.map((r) => [r.questionId, r.correct, r.submittedAt.getTime()])
    )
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
    expect(body.data).toMatchObject({ stored: 3 })

    expect(await db.practiceQuizAttempt.count({ where: { studentId, quizId: quiz.quizId! } })).toBe(3)
    // Older quizzes keep their rows: a different quiz id never collides.
    expect(await db.practiceQuizAttempt.count({ where: { studentId, quizId: { not: quiz.quizId! } } })).toBeGreaterThan(0)
  })
})

describe("D2 — many students at the same moment", () => {
  it("25 students hand in at the same moment: every quiz is saved, and a second hand-in answers 409", async () => {
    const classRoom = await db.classRoom.findFirstOrThrow()
    // 25 students, each with their own session, quiz and answers.
    const students: { token: string; studentNo: string }[] = []
    for (let i = 1; i <= 25; i++) {
      const user = await db.user.create({
        data: { email: `d2-student-${i}-${Date.now()}@test.local`, passwordHash: "x", fullName: `Student ${i}`, roles: { create: { roleId: roleStudentId } } },
      })
      await db.student.create({
        data: { schoolId: (await db.school.findFirstOrThrow()).id, userId: user.id, studentNo: `D2-${i}`, fullName: `Student ${i}`, gender: "MALE", dateOfBirth: now, currentClassRoomId: classRoom.id },
      })
      students.push({
        token: await signSession({ sub: user.id, email: "", name: "STUDENT", locale: "en", roles: ["STUDENT"], perms: [] }),
        studentNo: `D2-${i}`,
      })
    }

    // Everyone generates a quiz inside their own session context.
    const quizzes = await Promise.all(
      students.map((s) =>
        withSession(s.token, async () => {
          const res = await getQuiz(jsonRequest("/api/v1/assistant/practice-quiz"))
          expect(res.status).toBe(200)
          return (await res.json()).data as { quizId: string; quizToken: string; questions: { id: string }[] }
        })
      )
    )
    expect(quizzes.every((quiz) => quiz.questions.length > 0)).toBe(true)

    // All 25 hand in at the same moment — every one is saved.
    const results = await Promise.all(
      quizzes.map((quiz, i) =>
        withSession(students[i].token, () =>
          submitQuiz(jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken: quiz.quizToken, answers: Object.fromEntries(quiz.questions.map((x) => [x.id, "0"])) }))
        ).then((res) => res.status)
      )
    )
    expect(results.filter((s) => s === 200)).toHaveLength(25)
    expect(results.filter((s) => s === 409)).toHaveLength(0)
    expect(await db.practiceQuizAttempt.count()).toBeGreaterThanOrEqual(25 * 3)

    // A second hand-in still answers 409 and stores nothing more.
    const first = quizzes[0]
    const before = await db.practiceQuizAttempt.count({ where: { quizId: first.quizId } })
    const res = await withSession(students[0].token, () =>
      submitQuiz(jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken: first.quizToken, answers: Object.fromEntries(first.questions.map((x) => [x.id, "0"])) }))
    )
    expect(res.status).toBe(409)
    expect(await db.practiceQuizAttempt.count({ where: { quizId: first.quizId } })).toBe(before)
  })

  it("60 students hand in at the same moment: every quiz is saved", async () => {
    const classRoom = await db.classRoom.findFirstOrThrow()
    const schoolId = (await db.school.findFirstOrThrow()).id
    const students: { token: string }[] = []
    for (let i = 1; i <= 60; i++) {
      const user = await db.user.create({
        data: { email: `d2b-student-${i}-${Date.now()}@test.local`, passwordHash: "x", fullName: `Student B${i}`, roles: { create: { roleId: roleStudentId } } },
      })
      await db.student.create({
        data: { schoolId, userId: user.id, studentNo: `D2B-${i}`, fullName: `Student B${i}`, gender: "FEMALE", dateOfBirth: now, currentClassRoomId: classRoom.id },
      })
      students.push({ token: await signSession({ sub: user.id, email: "", name: "STUDENT", locale: "en", roles: ["STUDENT"], perms: [] }) })
    }

    const quizzes = await Promise.all(
      students.map((s) =>
        withSession(s.token, async () => {
          const res = await getQuiz(jsonRequest("/api/v1/assistant/practice-quiz"))
          expect(res.status).toBe(200)
          return (await res.json()).data as { quizToken: string; questions: { id: string }[] }
        })
      )
    )
    const results = await Promise.all(
      quizzes.map((quiz, i) =>
        withSession(students[i].token, () =>
          submitQuiz(jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken: quiz.quizToken, answers: Object.fromEntries(quiz.questions.map((x) => [x.id, "1"])) }))
        ).then((res) => res.status)
      )
    )
    expect(results.filter((s) => s === 200)).toHaveLength(60)
    expect(results.filter((s) => s === 409)).toHaveLength(0)
  })
})
