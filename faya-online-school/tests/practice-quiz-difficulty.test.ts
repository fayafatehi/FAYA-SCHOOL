// FUT-05 batch 4 — difficulty sequencing across attempts: the quiz aims at
// the student's demonstrated practice accuracy (struggling → easier round,
// strong → harder round). With no attempt history nothing changes: selection
// and rng consumption stay exactly the batch-1/2 behaviour.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { GET as generateGET } from "@/app/api/v1/assistant/practice-quiz/route"
import {
  chooseDifficultyBand,
  practiceAccuracyOf,
  selectPracticeQuestions,
  type PoolQuestion,
} from "@/lib/practice-quiz"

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

let studentUserId = ""
let studentId = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Sequenced school", nameAr: "مدرسة", code: "Q" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: "school", level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const a = await db.classRoom.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } })
  const subject = await db.subject.create({ data: { schoolId: "school", code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  await db.classSubject.create({ data: { classRoomId: a.id, subjectId: subject.id } })

  studentUserId = await signInAs("STUDENT")
  const s = await db.student.create({
    data: { schoolId: "school", studentNo: "FAYA-STU-Q001", fullName: "Sequenced Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: a.id, userId: studentUserId },
  })
  studentId = s.id

  const defs = [
    ["qEasy1", "EASY", "0"],
    ["qMid1", "MEDIUM", "0"],
    ["qHard1", "HARD", "0"],
    ["qHard2", "HARD", "1"],
    ["qHard3", "HARD", "0"],
    ["qHard4", "HARD", "1"],
    ["qHard5", "HARD", "0"],
  ] as const
  for (const [id, difficulty, correct] of defs) {
    await db.questionBank.create({
      data: {
        id, schoolId: "school", subjectId: subject.id, type: "MCQ", text: `Question ${id}`, textAr: `سؤال ${id}`,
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

describe("chooseDifficultyBand (pure)", () => {
  test("no history means no preference", () => {
    expect(chooseDifficultyBand(null)).toBeNull()
  })

  test("the bands at the documented boundaries", () => {
    expect(chooseDifficultyBand(0)).toBe("EASY")
    expect(chooseDifficultyBand(0.39)).toBe("EASY")
    expect(chooseDifficultyBand(0.4)).toBe("MEDIUM")
    expect(chooseDifficultyBand(0.75)).toBe("MEDIUM")
    expect(chooseDifficultyBand(0.76)).toBe("HARD")
    expect(chooseDifficultyBand(1)).toBe("HARD")
  })
})

describe("practiceAccuracyOf (pure)", () => {
  test("null on an empty history", () => {
    expect(practiceAccuracyOf([])).toBeNull()
  })
  test("correct share of the answered questions", () => {
    expect(practiceAccuracyOf([{ correct: true }, { correct: true }, { correct: false }])).toBeCloseTo(2 / 3)
  })
})

describe("band-first selection (pure)", () => {
  const pool = [q("e1", "s1", "EASY"), q("m1", "s1", "MEDIUM"), q("h1", "s1", "HARD")]

  test("EASY band picks the easy question first", () => {
    expect(selectPracticeQuestions(pool, ["s1"], 1, rng, undefined, "EASY").map((x) => x.id)).toEqual(["e1"])
  })

  test("MEDIUM band picks the middle question first", () => {
    expect(selectPracticeQuestions(pool, ["s1"], 1, rng, undefined, "MEDIUM").map((x) => x.id)).toEqual(["m1"])
  })

  test("HARD band picks the hard question first", () => {
    expect(selectPracticeQuestions(pool, ["s1"], 1, rng, undefined, "HARD").map((x) => x.id)).toEqual(["h1"])
  })

  test("the band never changes the quiz length", () => {
    expect(selectPracticeQuestions(pool, ["s1"], 2, rng, undefined, "EASY")).toHaveLength(2)
  })

  test("unknown difficulty counts as MEDIUM, so an EASY band skips it first", () => {
    const poolUnknown = [q("u1", "s1", null), q("e1", "s1", "EASY")]
    expect(selectPracticeQuestions(poolUnknown, ["s1"], 1, rng, undefined, "EASY").map((x) => x.id)).toEqual(["e1"])
    expect(selectPracticeQuestions(poolUnknown, ["s1"], 1, rng, undefined, "MEDIUM").map((x) => x.id)).toEqual(["u1"])
  })

  test("no band = the selection is untouched (byte-identical no-history rule)", () => {
    const without = selectPracticeQuestions(pool, ["s1"], 2, rng)
    const withNull = selectPracticeQuestions(pool, ["s1"], 2, rng, new Map(), null)
    expect(withNull.map((x) => x.id)).toEqual(without.map((x) => x.id))
  })

  test("the band survives a real shuffle (non-identity rng)", () => {
    const bigPool = [q("e1", "s1", "EASY"), q("e2", "s1", "EASY"), q("h1", "s1", "HARD"), q("h2", "s1", "HARD")]
    const realShuffleRng = () => 0.3
    const picked = selectPracticeQuestions(bigPool, ["s1"], 2, realShuffleRng, undefined, "HARD")
    expect(picked.map((x) => x.id).sort()).toEqual(["h1", "h2"])
  })
})

describe("generate routes the band through the payload", () => {
  test("a fresh student has no band", async () => {
    const res = await call(generateGET, "/api/v1/assistant/practice-quiz")
    expect(res.status).toBe(200)
    expect(res.data.difficulty).toBeNull()
  })

  test("an all-wrong history brings the easier questions first", async () => {
    await db.practiceQuizAttempt.deleteMany({ where: { studentId } })
    const quizId = "quiz-wrong"
    // Backdated past the 1-day repeat of a wrong answer, so the ladder lets
    // the questions come back and the accuracy still drives the band.
    for (const qid of ["qEasy1", "qHard1"]) {
      await db.practiceQuizAttempt.create({ data: { studentId, questionId: qid, quizId, correct: false, submittedAt: new Date(Date.now() - 2 * 86_400_000) } })
    }
    const res = await call(generateGET, "/api/v1/assistant/practice-quiz")
    expect(res.status).toBe(200)
    expect(res.data.difficulty).toBe("EASY")
    expect(res.data.questions[0].id).toBe("qEasy1")
  })

  test("a strong history fills the quiz with harder questions", async () => {
    await db.practiceQuizAttempt.deleteMany({ where: { studentId } })
    const quizId = "quiz-right"
    // Backdated past the 3-day repeat of a right answer.
    for (const qid of ["qEasy1", "qHard1"]) {
      await db.practiceQuizAttempt.create({ data: { studentId, questionId: qid, quizId, correct: true, submittedAt: new Date(Date.now() - 5 * 86_400_000) } })
    }
    const res = await call(generateGET, "/api/v1/assistant/practice-quiz")
    expect(res.status).toBe(200)
    expect(res.data.difficulty).toBe("HARD")
    // The pool holds 5 HARD + 1 MEDIUM + 1 EASY and the quiz takes 5: the
    // HARD band pushes the easy question out of the selection entirely.
    const ids = res.data.questions.map((x: { id: string }) => x.id)
    expect(ids).toHaveLength(5)
    expect(ids).not.toContain("qEasy1")
    expect(ids).toContain("qHard1")
  })
})
