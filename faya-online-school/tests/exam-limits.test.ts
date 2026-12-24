import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { ANSWER, call, createSchool, type TestSchool } from "./helpers/school"
import { db } from "@/lib/prisma"
import { readLocalAnswers, unsavedAnswers, writeLocalAnswers } from "@/lib/exam-local-copy"
import { GET as examDetail, PATCH as updateExam } from "@/app/api/v1/exams/[id]/route"
import { GET as listExams, POST as createExam } from "@/app/api/v1/exams/route"
import { PATCH as saveAnswers, POST as start } from "@/app/api/v1/exams/[id]/attempt/route"
import { POST as submit } from "@/app/api/v1/exams/[id]/attempt/submit/route"
import { POST as publish } from "@/app/api/v1/exams/[id]/publish/route"

// One attempt, in time, by the right class, with every typed answer kept.

jest.setTimeout(60_000)

const MIN = 60_000
let s: TestSchool
let questionId: string
let manager: string
const params = () => ({ id: s.examId })
const asStudent = () => signInAs("STUDENT", s.own.studentUserId)
const asManager = () => signInAs("ACADEMIC_MANAGER", manager)
const begin = () => call(start, "/x", { method: "POST", params: params() })
const hand = (answers?: Record<string, string>) => call(submit, "/x", { method: "POST", body: answers && { answers }, params: params() })
const attempts = () => db.examResult.findMany({ where: { examId: s.examId, studentId: s.own.studentId }, orderBy: { attemptNo: "asc" } })
const setExam = (data: object) => db.exam.update({ where: { id: s.examId }, data })

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  questionId = (await db.examQuestion.findFirstOrThrow({ where: { examId: s.examId } })).id
  manager = await signInAs("ACADEMIC_MANAGER")
})

beforeEach(async () => {
  await db.examResult.deleteMany({ where: { examId: s.examId } })
  await setExam({ status: "PUBLISHED", examDate: new Date(Date.now() - 10 * MIN), closesAt: new Date(Date.now() + 60 * MIN), maxAttempts: 1, durationMin: 30 })
  await asStudent()
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("allows one attempt, and as many as staff set", async () => {
  expect((await begin()).status).toBe(200)
  expect((await hand({ [questionId]: "wrong" })).status).toBe(200)
  const again = await begin()
  expect([again.status, again.error.code]).toEqual([409, "NO_ATTEMPTS_LEFT"])
  expect(await attempts()).toHaveLength(1)

  await asManager()
  expect((await call(updateExam, "/x", { method: "PATCH", body: { maxAttempts: 2 }, params: params() })).status).toBe(200)
  await asStudent()
  expect((await begin()).status).toBe(200)
})

it("cannot be started before it opens or after it closes", async () => {
  await setExam({ closesAt: new Date(Date.now() - 1000) })
  expect((await begin()).error.code).toBe("EXAM_CLOSED")
  await setExam({ examDate: new Date(Date.now() + 60 * MIN), closesAt: new Date(Date.now() + 120 * MIN) })
  expect((await begin()).error.code).toBe("EXAM_NOT_OPEN")
  expect(await attempts()).toHaveLength(0)
})

it("ends a running attempt at the closing time", async () => {
  await setExam({ closesAt: new Date(Date.now() + 5 * MIN) })
  const started = await begin()
  expect(started.data.remainingSeconds).toBeLessThanOrEqual(300)
  await setExam({ closesAt: new Date(Date.now() - MIN) })
  expect((await call(saveAnswers, "/x", { method: "PATCH", body: { answers: { [questionId]: ANSWER } }, params: params() })).error.code).toBe("EXAM_TIME_EXPIRED")
  // Handed in too late: it counts, without the answers that came after the end.
  const late = await hand({ [questionId]: ANSWER })
  expect(late.data).toMatchObject({ submitted: true, late: true, score: 0 })
})

it("is for the students of its class only", async () => {
  await setExam({ classRoomId: s.otherClassId })
  expect((await begin()).status).toBe(403)
  expect((await call(examDetail, "/x", { params: params() })).status).toBe(403)
  await signInAs("PARENT", s.own.parentUserId)
  expect((await call(examDetail, "/x", { params: params() })).status).toBe(403)
  await setExam({ classRoomId: s.classRoomId })
  expect((await call(examDetail, "/x", { params: params() })).status).toBe(200)
  expect((await call(examDetail, `/x?studentId=${s.other.studentId}`, { params: params() })).status).toBe(403)
})

it("grades the answers sent with the submission", async () => {
  await begin()
  const res = await hand({ [questionId]: ANSWER, "not-in-this-exam": "x" })
  expect(res.data).toMatchObject({ submitted: true, late: false, score: 1 })
  const [saved] = await attempts()
  expect(JSON.parse(saved.answers!).answers).toEqual({ [questionId]: ANSWER })
  // A save that was still on its way changes nothing.
  expect((await call(saveAnswers, "/x", { method: "PATCH", body: { answers: { [questionId]: "x" } }, params: params() })).status).toBe(404)
  expect(await attempts()).toEqual([saved])
})

it("still accepts a submission with no body, using what was saved", async () => {
  await begin()
  await call(saveAnswers, "/x", { method: "PATCH", body: { answers: { [questionId]: ANSWER } }, params: params() })
  expect((await hand()).data.score).toBe(1)
})

it("shows students their limits, and a score only once published", async () => {
  await begin()
  await hand({ [questionId]: ANSWER })
  const listed = (await call(listExams, "/x")).data.items.find((e: { id: string }) => e.id === s.examId)
  expect(listed).toMatchObject({ maxAttempts: 1, attemptsUsed: 1 })
  expect(listed.closesAt).toBeTruthy()
  expect((await call(examDetail, "/x", { params: params() })).data.bestScore).toBeNull()
})

it("reopening gives one more attempt, after the closing time is moved", async () => {
  await begin()
  await hand()
  await setExam({ closesAt: new Date(Date.now() - 1000), status: "CLOSED" })
  await asManager()
  const reopen = (body = {}) => call(publish, "/x", { method: "POST", body: { action: "reopen", ...body }, params: params() })
  expect((await reopen()).error.code).toBe("CLOSING_TIME_PASSED")
  expect((await reopen({ closesAt: new Date(Date.now() + 60 * MIN).toISOString() })).status).toBe(200)
  await asStudent()
  expect((await begin()).status).toBe(200)
  await hand()
  expect((await begin()).error.code).toBe("NO_ATTEMPTS_LEFT")
})

it("a new exam always gets a closing time", async () => {
  await asManager()
  const body = { termId: s.termId, classRoomId: s.classRoomId, subjectId: s.subjectId, title: "New", examDate: "2027-01-10T08:00:00Z" }
  const { data } = await call(createExam, "/x", { method: "POST", body })
  expect(await db.exam.findUniqueOrThrow({ where: { id: data.id } })).toMatchObject({ closesAt: new Date("2027-01-11T08:00:00Z"), maxAttempts: 1 })
  expect((await call(createExam, "/x", { method: "POST", body: { ...body, closesAt: "2027-01-10T07:00:00Z" } })).status).toBe(422)
})

describe("the copy on the student's device", () => {
  const memory = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), size: () => m.size }
  }

  it("holds what the server has not confirmed, and goes once it has", () => {
    const store = memory()
    const typed = { a: "1", b: "2", c: "" }
    writeLocalAnswers("attempt1", unsavedAnswers(typed, { a: "1" }), store)
    expect(readLocalAnswers("attempt1", store)).toEqual({ b: "2" })
    expect(readLocalAnswers("attempt2", store)).toEqual({})
    writeLocalAnswers("attempt1", unsavedAnswers(typed, typed), store)
    expect(store.size()).toBe(0)
  })

  it("keeps an answer the student cleared", () => {
    expect(unsavedAnswers({ a: "" }, { a: "old" })).toEqual({ a: "" })
  })

  it("survives a damaged copy or blocked storage", () => {
    const store = memory()
    store.setItem("faya-exam-answers:x", "{oops")
    expect(readLocalAnswers("x", store)).toEqual({})
    const full = { ...memory(), setItem: () => { throw new Error("full") } }
    expect(() => writeLocalAnswers("x", { a: "1" }, full)).not.toThrow()
    expect(readLocalAnswers("x", null)).toEqual({})
  })
})
