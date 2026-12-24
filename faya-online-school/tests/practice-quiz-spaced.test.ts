// FUT-05 batch 2 — spaced repetition and difficulty sequencing for practice
// quizzes. Selection with a history map sends the questions the student got
// wrong back to the front, keeps the mastered ones at the end, and the chosen
// quiz ramps up easy → hard. Wrong answers are stored per question, so the
// memory survives across quizzes.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as generateGET } from "@/app/api/v1/assistant/practice-quiz/route"
import { POST as submitPOST } from "@/app/api/v1/assistant/practice-quiz/submit/route"
import { orderQuestionsByDifficulty, selectPracticeQuestions, type PoolQuestion, type QuestionHistoryMap } from "@/lib/practice-quiz"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

const q = (id: string, subjectId: string | null, difficulty: string | null): PoolQuestion => ({
  id,
  subjectId,
  difficulty,
  points: 1,
  text: `Q ${id}`,
  textAr: null,
  options: ["a", "b", "c"],
})

const rng = () => 0.999999

let studentId = ""
let studentUserId = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Spaced school", nameAr: "مدرسة", code: "S" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: "school", level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const a = await db.classRoom.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } })
  const subject = await db.subject.create({ data: { schoolId: "school", code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  await db.classSubject.create({ data: { classRoomId: a.id, subjectId: subject.id } })

  studentUserId = await signInAs("STUDENT")
  const s = await db.student.create({
    data: { schoolId: "school", studentNo: "FAYA-STU-S001", fullName: "Spaced Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: a.id, userId: studentUserId },
  })
  studentId = s.id

  // Five practice questions with a known difficulty ladder.
  const defs = [
    ["qEasy1", "EASY", "0"],
    ["qEasy2", "EASY", "1"],
    ["qMid1", "MEDIUM", "0"],
    ["qMid2", null, "0"],
    ["qHard1", "HARD", "0"],
  ] as const
  for (const [id, difficulty, correct] of defs) {
    await db.questionBank.create({
      data: {
        schoolId: "school", subjectId: subject.id, type: "MCQ", text: `Question ${id}`, textAr: `سؤال ${id}`,
        options: JSON.stringify(["alpha", "beta", "gamma"]), correctAnswer: correct, points: 1,
        practiceAllowed: true, difficulty,
      },
    })
  }
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("selection with a practice history (pure)", () => {
  const pool = [q("wrong1", "math", "EASY"), q("fresh1", "math", "MEDIUM"), q("known1", "math", "HARD"), q("fresh2", "art", "EASY")]
  const history: QuestionHistoryMap = new Map([
    ["wrong1", { lastCorrect: false }],
    ["known1", { lastCorrect: true }],
  ])

  it("wrong last time comes first, then fresh (never attempted), then answered right", () => {
    // The known bucket is last regardless of subject: fresh2 (art, never
    // attempted) legitimately precedes known1 (math, already mastered).
    const picked = selectPracticeQuestions(pool, ["math"], 4, rng, history)
    expect(picked.map((x) => x.id)).toEqual(["wrong1", "fresh1", "fresh2", "known1"])
  })

  it("the known bucket is capped last and only reached when the others are short", () => {
    const picked = selectPracticeQuestions(pool, ["math"], 2, rng, history)
    expect(picked.map((x) => x.id)).toEqual(["wrong1", "fresh1"])
  })

  it("without a history the batch-1 behaviour is unchanged", () => {
    const noHistory = selectPracticeQuestions(pool, ["math"], 2, rng)
    const emptyHistory = selectPracticeQuestions(pool, ["math"], 2, rng, new Map())
    expect(noHistory.map((x) => x.id)).toEqual(emptyHistory.map((x) => x.id))
    expect(noHistory[0].id).toBe("wrong1") // weak-subject interleaving still leads
  })

  it("stays deterministic for a fixed rng", () => {
    const a = selectPracticeQuestions(pool, ["math"], 4, rng, history)
    const b = selectPracticeQuestions(pool, ["math"], 4, rng, history)
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id))
  })
})

describe("difficulty sequencing (pure)", () => {
  it("orders easy → medium → hard and treats unknown as medium", () => {
    const picked = [q("h", "math", "HARD"), q("u", "math", null), q("e2", "math", "EASY"), q("m", "math", "MEDIUM"), q("e1", "math", "easy")]
    expect(orderQuestionsByDifficulty(picked).map((x) => x.id)).toEqual(["e2", "e1", "u", "m", "h"])
  })

  it("is a stable sort: ties keep their selection order", () => {
    const picked = [q("m1", "math", "MEDIUM"), q("m2", "math", "MEDIUM"), q("e1", "math", "EASY")]
    expect(orderQuestionsByDifficulty(picked).map((x) => x.id)).toEqual(["e1", "m1", "m2"])
  })
})

describe("the memory survives across quizzes (database)", () => {
  it("generate → submit wrong → the next generate re-asks that question first and reports it", async () => {
    await signInAs("STUDENT", studentUserId)

    // 1. First quiz: all fresh, difficulty-ordered ascending.
    const first = await call(generateGET, "/x")
    expect(first.status).toBe(200)
    expect(first.data.questions).toHaveLength(5)
    expect(first.data.reviewCount).toBe(0)
    const firstIds = first.data.questions.map((x: { id: string }) => x.id)
    // Within a difficulty rank the order is random (rng), but the ranks must
    // be non-decreasing: all EASY before all MEDIUM/unknown before HARD.
    const rankOf = (id: string) => ({ qEasy1: 0, qEasy2: 0, qMid1: 1, qMid2: 1, qHard1: 2 } as Record<string, number>)[id]
    const ranks = firstIds.map((id: string) => rankOf(id))
    expect([...ranks].sort((a: number, b: number) => a - b)).toEqual(ranks)

    // 2. Answer everything wrong through the submit route.
    const answers: Record<string, string> = {}
    for (const id of firstIds) answers[id] = "9" // out of range → wrong
    const submitted = await call(submitPOST, "/x", { method: "POST", body: { quizToken: first.data.quizToken, answers } })
    expect(submitted.status).toBe(200)
    expect(submitted.data.earned).toBe(0)
    expect(submitted.data.stored).toBe(5)
    expect(await db.practiceQuizAttempt.count({ where: { studentId } })).toBe(5)

    // 3. Second quiz: the missed questions come back to the front.
    const second = await call(generateGET, "/x")
    expect(second.status).toBe(200)
    expect(second.data.reviewCount).toBe(5)
    const secondIds = second.data.questions.map((x: { id: string }) => x.id)
    expect(new Set(secondIds)).toEqual(new Set(firstIds))

    // 4. Answer them all right: the memory flips and nothing is "review" anymore.
    const gradedMap = new Map<string, number>(
      submitted.data.perQuestion.map((p: { questionId: string; correctIndex: number | null }) => [p.questionId, p.correctIndex])
    )
    const rightAnswers: Record<string, string> = {}
    for (const id of secondIds) rightAnswers[id] = String(gradedMap.get(id))
    const retry = await call(submitPOST, "/x", { method: "POST", body: { quizToken: second.data.quizToken, answers: rightAnswers } })
    expect(retry.status).toBe(200)
    expect(retry.data.earned).toBe(retry.data.total)

    const third = await call(generateGET, "/x")
    expect(third.status).toBe(200)
    expect(third.data.reviewCount).toBe(0)
    expect(await db.practiceQuizAttempt.count({ where: { studentId } })).toBe(10)
  })
})
