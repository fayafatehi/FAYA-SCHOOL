import { createTestDatabase, headersMock, jsonRequest, prismaCli, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { signPracticeQuiz } from "@/lib/practice-quiz-token"
import { GET as getQuiz } from "@/app/api/v1/assistant/practice-quiz/route"
import { POST as submitQuiz } from "@/app/api/v1/assistant/practice-quiz/submit/route"
import { GET as listPractice, PATCH as setPractice } from "@/app/api/v1/question-bank/practice/route"

// A question used in an exam must never be served or graded as practice.

jest.setTimeout(60_000)

const now = new Date()
let studentUser: string
let teacherUser: string
let studentId: string
let examId: string
const q: Record<string, string> = {}

async function quiz() {
  const res = await getQuiz(jsonRequest("/api/v1/assistant/practice-quiz"))
  return (await res.json()).data as { quizToken: string | null; questions: { id: string }[] }
}

async function submit(quizToken: string, ids: string[]) {
  const answers = Object.fromEntries(ids.map((id) => [id, "1"]))
  const res = await submitQuiz(jsonRequest("/api/v1/assistant/practice-quiz/submit", "POST", { quizToken, answers }))
  return { status: res.status, body: await res.json() }
}

async function setAllowed(questionId: string, practiceAllowed: boolean) {
  const res = await setPractice(jsonRequest("/api/v1/question-bank/practice", "PATCH", { questionId, practiceAllowed }))
  return { status: res.status, body: await res.json() }
}

beforeAll(async () => {
  createTestDatabase()
  const [school, other] = await Promise.all(["A", "B"].map((code) => db.school.create({ data: { name: code, nameAr: code, code } })))
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: now, endDate: now, isActive: true } })
  const term = await db.term.create({ data: { academicYearId: year.id, name: "T", nameAr: "T", startDate: now, endDate: now } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const classRoom = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const [math, art] = await Promise.all(["MATH", "ART"].map((code) => db.subject.create({ data: { schoolId: school.id, code, name: code, nameAr: code } })))

  teacherUser = await signInAs("TEACHER")
  const teacher = await db.employee.create({
    data: { schoolId: school.id, userId: teacherUser, employeeNo: "E1", fullName: "Teacher", position: "Teacher", hireDate: now, isTeacher: true },
  })
  // Maths is taught in the class. Art is not one of its subjects.
  await db.classSubject.create({ data: { classRoomId: classRoom.id, subjectId: math.id, teacherId: teacher.id } })

  studentUser = await signInAs("STUDENT")
  studentId = (
    await db.student.create({
      data: { schoolId: school.id, userId: studentUser, studentNo: "S1", fullName: "Student", gender: "FEMALE", dateOfBirth: now, currentClassRoomId: classRoom.id },
    })
  ).id

  const add = async (key: string, data: { schoolId?: string; subjectId?: string; practiceAllowed?: boolean }) => {
    const row = await db.questionBank.create({
      data: { schoolId: school.id, subjectId: math.id, type: "MCQ", text: key, options: JSON.stringify(["wrong", "right"]), correctAnswer: "1", practiceAllowed: true, ...data },
    })
    q[key] = row.id
  }
  await add("practice", {})
  await add("later", {})
  await add("inExam", {})
  await add("notAllowed", { practiceAllowed: false })
  await add("otherSubject", { subjectId: art.id })
  await add("otherSchool", { schoolId: other.id })

  const exam = await db.exam.create({
    data: { schoolId: school.id, termId: term.id, classRoomId: classRoom.id, subjectId: math.id, title: "Draft exam", examDate: now, status: "DRAFT", questions: { create: [{ questionBankId: q.inExam }] } },
  })
  examId = exam.id
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("practice quizzes and exam questions", () => {
  it("serves only questions cleared for practice, in the student's subjects, and in no exam", async () => {
    await signInAs("STUDENT", studentUser)
    const { questions, quizToken } = await quiz()
    expect(questions.map((x) => x.id).sort()).toEqual([q.practice, q.later].sort())
    expect(quizToken).toEqual(expect.any(String))
    expect(JSON.stringify(questions)).not.toContain("correctAnswer")
  })

  it("grades the quiz the student was given", async () => {
    await signInAs("STUDENT", studentUser)
    const { quizToken } = await quiz()
    const { status, body } = await submit(quizToken!, [q.practice])
    expect(status).toBe(200)
    expect(body.data).toMatchObject({ earned: 1, total: 1, withdrawn: [] })
  })

  it("refuses answers to a question that was not in the quiz", async () => {
    await signInAs("STUDENT", studentUser)
    const { quizToken } = await quiz()
    for (const id of [q.inExam, q.notAllowed, q.otherSubject, q.otherSchool]) {
      const { status, body } = await submit(quizToken!, [q.practice, id])
      expect(status).toBe(403)
      expect(JSON.stringify(body)).not.toContain("right")
    }
  })

  it("refuses a quiz that is missing, altered or given to someone else", async () => {
    await signInAs("STUDENT", studentUser)
    const { quizToken } = await quiz()
    expect((await submit("", [q.practice])).status).toBe(422)
    expect((await submit(`${quizToken}x`, [q.practice])).status).toBe(403)
    expect((await submit(await signPracticeQuiz("another-student", [q.practice], "quiz-x"), [q.practice])).status).toBe(403)
  })

  it("never grades a question outside the rules, even with a quiz that names it", async () => {
    await signInAs("STUDENT", studentUser)
    const ids = [q.inExam, q.notAllowed, q.otherSubject, q.otherSchool]
    const { status, body } = await submit(await signPracticeQuiz(studentId, ids, "quiz-y"), ids)
    expect(status).toBe(200)
    expect(body.data).toMatchObject({ earned: 0, total: 0, perQuestion: [] })
    expect(body.data.withdrawn.sort()).toEqual([...ids].sort())
    expect(JSON.stringify(body)).not.toContain("right")
  })

  it("stops serving and grading a question once an exam uses it", async () => {
    await signInAs("STUDENT", studentUser)
    // C6: earlier submissions left the questions not due yet — backdate them
    // past their repeat day (the ladder can be at the 7-day rung) so a quiz
    // can be generated at all.
    await db.practiceQuizAttempt.updateMany({ where: { studentId }, data: { submittedAt: new Date(Date.now() - 8 * 24 * 3600_000) } })
    const { quizToken } = await quiz()
    await db.examQuestion.create({ data: { examId, questionBankId: q.later } })

    const { body } = await submit(quizToken!, [q.practice, q.later])
    expect(body.data.perQuestion.map((p: { questionId: string }) => p.questionId)).toEqual([q.practice])
    expect(body.data.withdrawn).toEqual([q.later])
    // The fresh attempts are not due yet (this one was correct — the 7-day
    // rung) — backdate them again; the exam-using question still never returns.
    await db.practiceQuizAttempt.updateMany({ where: { studentId }, data: { submittedAt: new Date(Date.now() - 8 * 24 * 3600_000) } })
    expect((await quiz()).questions.map((x) => x.id)).toEqual([q.practice])
  })
})

describe("choosing practice questions", () => {
  it("lets a teacher switch a question of a subject they teach", async () => {
    await signInAs("TEACHER", teacherUser)
    expect((await setAllowed(q.notAllowed, true)).status).toBe(200)
    expect((await db.questionBank.findUniqueOrThrow({ where: { id: q.notAllowed } })).practiceAllowed).toBe(true)
    expect((await setAllowed(q.notAllowed, false)).status).toBe(200)
    expect((await db.questionBank.findUniqueOrThrow({ where: { id: q.notAllowed } })).practiceAllowed).toBe(false)
  })

  it("refuses a question used in an exam, and questions of other subjects and schools", async () => {
    await signInAs("TEACHER", teacherUser)
    expect((await setAllowed(q.inExam, true)).body.error.code).toBe("IN_USE")
    expect((await setAllowed(q.otherSubject, true)).status).toBe(404)
    expect((await setAllowed(q.otherSchool, true)).status).toBe(404)
  })

  it("lists the teacher's own questions without their answers", async () => {
    await signInAs("TEACHER", teacherUser)
    const body = await (await listPractice(jsonRequest("/api/v1/question-bank/practice"))).json()
    expect(body.data.items.map((i: { id: string }) => i.id).sort()).toEqual([q.practice, q.later, q.inExam, q.notAllowed].sort())
    expect(body.data.items.find((i: { id: string }) => i.id === q.inExam).usedInExam).toBe(true)
    expect(JSON.stringify(body)).not.toMatch(/correctAnswer|"options"/)
  })

  it.each(["STUDENT", "PARENT", "LIBRARIAN"])("is closed to %s", async (role) => {
    await signInAs(role)
    expect((await setAllowed(q.practice, false)).status).toBe(403)
    expect((await listPractice(jsonRequest("/api/v1/question-bank/practice"))).status).toBe(403)
  })
})

describe("adding practiceAllowed to an existing database", () => {
  it("keeps every question and leaves practice off", async () => {
    const before = await db.$queryRawUnsafe<{ id: string; text: string }[]>('SELECT "id", "text", "correctAnswer" FROM "QuestionBank" ORDER BY "id"')
    await db.$executeRawUnsafe('ALTER TABLE "QuestionBank" DROP COLUMN "practiceAllowed"')
    prismaCli("db", "execute", "--file", "prisma/changes/2026-12-24-question-practice-allowed.sql", "--schema", "prisma/schema.prisma")

    expect(await db.$queryRawUnsafe('SELECT "id", "text", "correctAnswer" FROM "QuestionBank" ORDER BY "id"')).toEqual(before)
    expect(await db.questionBank.count({ where: { practiceAllowed: true } })).toBe(0)
    // Exit code 0 means the database now matches the schema exactly.
    prismaCli("migrate", "diff", "--from-url", process.env.DATABASE_URL!, "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code")
  })
})
