import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { ANSWER, call, createSchool, getRoutes, type TestSchool } from "./helpers/school"
import { db } from "@/lib/prisma"
import { questionScope } from "@/lib/question-bank"
import { GET as listBank } from "@/app/api/v1/question-bank/route"
import { GET as resumeAttempt, POST as startAttempt } from "@/app/api/v1/exams/[id]/attempt/route"

// The right answers stay with the people who manage exams.

jest.setTimeout(120_000)

let s: TestSchool

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const bank = () => call(listBank, "/api/v1/question-bank?pageSize=100")

it.each(["STUDENT", "PARENT", "TEACHER", "SCHOOL_ADMIN"])("%s cannot list the question bank", async (role) => {
  await signInAs(role)
  const res = await bank()
  expect(res.status).toBe(403)
  expect(res.text).not.toContain(ANSWER)
})

it("an exam manager can", async () => {
  await signInAs("ACADEMIC_MANAGER")
  const res = await bank()
  expect(res.status).toBe(200)
  expect(res.data.items).toHaveLength(1)
  expect(res.data.items[0].correctAnswer).toBe(ANSWER)
})

it("a teacher is limited to the subjects they teach", async () => {
  const as = (userId: string) => ({ sub: userId, email: "", name: "", locale: "en", roles: ["TEACHER"], perms: ["exams:manage"] })
  const visible = async (userId: string) => db.questionBank.count({ where: (await questionScope(as(userId)))! })
  expect(await visible(s.teacherA.userId)).toBe(1)
  expect(await visible(s.teacherB.userId)).toBe(0)
  expect(await questionScope({ ...as(s.own.studentUserId), roles: ["STUDENT"] })).toBeNull()
})

it("a student gets no answer from any GET route, nor while sitting the exam", async () => {
  await signInAs("STUDENT", s.own.studentUserId)
  await db.examResult.deleteMany({ where: { examId: s.examId, studentId: s.own.studentId } })
  const params = { id: s.examId }
  const started = await call(startAttempt, "/x", { method: "POST", params })
  expect(started.status).toBe(200)
  expect(started.data.questions).toHaveLength(1)
  const resumed = await call(resumeAttempt, "/x", { params })
  for (const res of [started, resumed]) {
    expect(res.text).not.toContain(ANSWER)
    expect(res.text).not.toContain("correctAnswer")
  }

  const leaks: string[] = []
  for (const { route, GET } of getRoutes()) {
    const res = await call(GET, `/api/v1/${route}?pageSize=100&classRoomId=${s.classRoomId}&termId=${s.termId}`, {
      params: { id: s.examId, studentId: s.own.studentId, code: "x", payslipId: "x" },
    })
    if (res.text.includes(ANSWER) || res.text.includes("correctAnswer")) leaks.push(route)
  }
  expect(leaks).toEqual([])
})
