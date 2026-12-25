// FUT-05 batch 2 + C6 — spaced repetition for practice quizzes. A wrong
// answer comes back after 1 day, a right one after 3, the next right one
// after 7, and then the question is learned; a wrong answer restarts at 1
// day. Selection shows ONLY questions whose day has come — even when that
// makes the quiz shorter — and the choice stays deterministic.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as generateGET } from "@/app/api/v1/assistant/practice-quiz/route"
import { POST as submitPOST } from "@/app/api/v1/assistant/practice-quiz/submit/route"
import { orderQuestionsByDifficulty, questionSchedule, selectPracticeQuestions, type PoolQuestion, type QuestionSchedule } from "@/lib/practice-quiz"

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

const at = (dayOffset: number, hour = 8) => new Date(2026, 11, 1 + dayOffset, hour, 0, 0)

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

describe("the 1/3/7 ladder (pure)", () => {
  const NOW = at(10, 12)

  it("a wrong answer comes back after 1 day — not a minute earlier", () => {
    const wrong = questionSchedule([{ correct: false, submittedAt: at(10, 8) }], at(10, 8)) // same moment
    expect(wrong.due).toBe(false)
    const nextDay = questionSchedule([{ correct: false, submittedAt: at(10, 8) }], at(11, 8)) // +24h
    expect(nextDay.due).toBe(true)
    expect(nextDay.consecutiveRight).toBe(0)
  })

  it("a right answer after a wrong one comes back after 3 days", () => {
    const attempts = [
      { correct: false, submittedAt: at(1, 8) },
      { correct: true, submittedAt: at(2, 8) },
    ]
    expect(questionSchedule(attempts, at(4, 8)).due).toBe(false) // +2 days
    expect(questionSchedule(attempts, at(5, 8)).due).toBe(true) // +3 days
  })

  it("the next right answer waits 7 days, and one more right answer means learned", () => {
    const attempts = [
      { correct: false, submittedAt: at(1, 8) },
      { correct: true, submittedAt: at(2, 8) },
      { correct: true, submittedAt: at(5, 8) },
    ]
    expect(questionSchedule(attempts, at(11, 8)).due).toBe(false) // +7 days not reached
    expect(questionSchedule(attempts, at(12, 8)).due).toBe(true)
    const learned = questionSchedule([...attempts, { correct: true, submittedAt: at(13, 8) }], at(20, 8))
    expect(learned.learned).toBe(true)
    expect(learned.due).toBe(false)
  })

  it("a wrong answer starts again at 1 day, and a first-time-right question follows the same ladder", () => {
    const restarted = questionSchedule(
      [
        { correct: true, submittedAt: at(1, 8) },
        { correct: true, submittedAt: at(4, 8) },
        { correct: false, submittedAt: at(5, 8) },
      ],
      at(5, 20)
    )
    expect(restarted.consecutiveRight).toBe(0)
    expect(restarted.due).toBe(false)
    // A first-time-right question follows the same ladder: right → 3 days.
    expect(questionSchedule([{ correct: true, submittedAt: at(1, 8) }], at(3, 8)).due).toBe(false)
    expect(questionSchedule([{ correct: true, submittedAt: at(1, 8) }], at(4, 8)).due).toBe(true)
  })

  it("a question never attempted is always due; an interrupted ladder is not learned", () => {
    expect(questionSchedule([], NOW).due).toBe(true)
    // Two rights in a row (1 → 3 days rung): still waiting for its third
    // right answer, so it comes back — it is not learned.
    const attempts = [
      { correct: true, submittedAt: at(1, 8) },
      { correct: true, submittedAt: at(4, 8) },
    ]
    const interrupted = questionSchedule(attempts, NOW)
    expect(interrupted.learned).toBe(false)
    expect(interrupted.consecutiveRight).toBe(2)
    expect(questionSchedule(attempts, at(11, 8)).due).toBe(true) // the 7-day wait is over
  })
})

describe("selection with schedules (pure)", () => {
  const pool = [q("due1", "math", "EASY"), q("notDue", "math", "MEDIUM"), q("fresh1", "art", "EASY"), q("learned1", "math", "HARD")]
  const schedules = new Map<string, QuestionSchedule>([
    ["due1", { due: true, learned: false, lastCorrect: false, dueAt: at(9, 8), consecutiveRight: 0 }],
    ["notDue", { due: false, learned: false, lastCorrect: true, dueAt: at(30, 8), consecutiveRight: 1 }],
    ["learned1", { due: false, learned: true, lastCorrect: true, dueAt: null, consecutiveRight: 3 }],
  ])

  it("only questions whose day has come are shown — even when the quiz gets shorter", () => {
    expect(selectPracticeQuestions(pool, ["math"], 4, rng, schedules).map((x) => x.id)).toEqual(["due1", "fresh1"])
    expect(selectPracticeQuestions(pool, ["math"], 4, rng, schedules)).toHaveLength(2)
  })

  it("without schedules the batch-1 behaviour is unchanged", () => {
    const a = selectPracticeQuestions(pool, ["math"], 4, rng)
    const b = selectPracticeQuestions(pool, ["math"], 4, rng, new Map())
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id))
  })

  it("stays deterministic for a fixed rng", () => {
    const a = selectPracticeQuestions(pool, ["math"], 4, rng, schedules)
    const b = selectPracticeQuestions(pool, ["math"], 4, rng, schedules)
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
  it("generate → submit wrong → the wrong one does NOT come back before its day; backdated, it does", async () => {
    await signInAs("STUDENT", studentUserId)

    // 1. First quiz: all fresh, difficulty-ordered ascending.
    const first = await call(generateGET, "/x")
    expect(first.status).toBe(200)
    expect(first.data.questions).toHaveLength(5)
    expect(first.data.reviewCount).toBe(0)
    const firstIds = first.data.questions.map((x: { id: string }) => x.id)

    // 2. Answer everything wrong through the submit route.
    const answers: Record<string, string> = {}
    for (const id of firstIds) answers[id] = "9" // out of range → wrong
    const submitted = await call(submitPOST, "/x", { method: "POST", body: { quizToken: first.data.quizToken, answers } })
    expect(submitted.status).toBe(200)
    expect(submitted.data.earned).toBe(0)
    expect(submitted.data.stored).toBe(5)
    expect(await db.practiceQuizAttempt.count({ where: { studentId } })).toBe(5)

    // 3. A second quiz RIGHT NOW: the wrong ones are not due yet — the quiz
    //    is shorter, never showing a question before its day.
    const second = await call(generateGET, "/x")
    expect(second.status).toBe(200)
    expect(second.data.questions).toHaveLength(0)

    // 4. A plain second submission of the same quiz is refused (409).
    const resubmitted = await call(submitPOST, "/x", { method: "POST", body: { quizToken: first.data.quizToken, answers } })
    expect(resubmitted.status).toBe(409)

    // 5. Backdate the wrong answers by a day: now their day has come and the
    //    same questions come back.
    await db.practiceQuizAttempt.updateMany({ where: { studentId }, data: { submittedAt: new Date(Date.now() - 25 * 3600_000) } })
    const third = await call(generateGET, "/x")
    expect(third.status).toBe(200)
    expect(third.data.questions).toHaveLength(5)
    expect(third.data.reviewCount).toBe(5)
    expect(new Set(third.data.questions.map((x: { id: string }) => x.id))).toEqual(new Set(firstIds))
  })
})
