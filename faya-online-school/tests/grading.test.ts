// Phase 6 grading engine tests: auto-grading, weighted averages, GPA bands,
// deterministic shuffling and option resolution.
import {
  autoGrade,
  correctOptionValue,
  gpaFromPct,
  letterFromPct,
  mulberry32,
  normalizeText,
  parseOptions,
  shuffleWithSeed,
  weightedAverage,
  type GradableQuestion,
  type WeightedRecord,
} from "@/lib/grading"

describe("parseOptions / correctOptionValue", () => {
  it("parses option JSON safely", () => {
    expect(parseOptions(JSON.stringify(["a", "b"]))).toEqual(["a", "b"])
    expect(parseOptions(null)).toEqual([])
    expect(parseOptions("not-json")).toEqual([])
  })

  it("resolves the correct option value by index", () => {
    const options = JSON.stringify(["writed", "wrote", "written"])
    expect(correctOptionValue(options, "1")).toBe("wrote")
    expect(correctOptionValue(options, "9")).toBeNull()
    expect(correctOptionValue(options, null)).toBeNull()
  })
})

describe("normalizeText", () => {
  it("trims, lowercases and collapses whitespace", () => {
    expect(normalizeText("  Jupiter   ")).toBe("jupiter")
    expect(normalizeText("The  Milky WAY")).toBe("the milky way")
  })
})

describe("autoGrade", () => {
  const questions: GradableQuestion[] = [
    { id: "q1", type: "MCQ", options: JSON.stringify(["writed", "wrote", "written"]), correctAnswer: "1", points: 2 },
    { id: "q2", type: "TRUE_FALSE", options: JSON.stringify(["True", "False"]), correctAnswer: "0", points: 1 },
    { id: "q3", type: "SHORT_ANSWER", options: null, correctAnswer: "Jupiter", points: 3 },
    { id: "q4", type: "ESSAY", options: null, correctAnswer: null, points: 5 },
  ]

  it("awards full points for correct objective answers", () => {
    const result = autoGrade(questions, { q1: "wrote", q2: "True", q3: "  JUPITER ", q4: "anything" })
    expect(result.objectiveScore).toBe(6)
    expect(result.objectiveMax).toBe(6)
    expect(result.manualMax).toBe(5)
    expect(result.needsManual).toBe(true)
    expect(result.perQuestion.q3.correct).toBe(true)
    expect(result.perQuestion.q4.correct).toBeNull()
  })

  it("scores zero for wrong or missing answers", () => {
    const result = autoGrade(questions, { q1: "written", q2: "", q4: "essay" })
    expect(result.objectiveScore).toBe(0)
    expect(result.perQuestion.q1.correct).toBe(false)
    expect(result.perQuestion.q2.correct).toBe(false)
    expect(result.needsManual).toBe(true)
  })

  it("is fully automatic without essay questions", () => {
    const objectiveOnly = questions.filter((q) => q.type !== "ESSAY")
    const result = autoGrade(objectiveOnly, { q1: "wrote", q2: "True", q3: "jupiter" })
    expect(result.needsManual).toBe(false)
    expect(result.manualMax).toBe(0)
    expect(result.objectiveScore).toBe(6)
  })
})

describe("weightedAverage", () => {
  const records: WeightedRecord[] = [
    { type: "QUIZ", score: 80, maxScore: 100 },
    { type: "QUIZ", score: 100, maxScore: 100 },
    { type: "EXAM", score: 60, maxScore: 100 },
  ]

  it("averages percentages per type and applies weights", () => {
    // QUIZ avg 90, EXAM 60; weights QUIZ .2 / EXAM .8 -> 0.2*90 + 0.8*60 = 66
    expect(weightedAverage(records, { QUIZ: 0.2, EXAM: 0.8 })).toBeCloseTo(66, 5)
  })

  it("falls back to the plain mean without weights", () => {
    // (90 + 60) / 2
    expect(weightedAverage(records)).toBeCloseTo(75, 5)
  })

  it("re-normalizes when a weighted type is absent", () => {
    const partial: WeightedRecord[] = [{ type: "EXAM", score: 50, maxScore: 100 }]
    expect(weightedAverage(partial, { QUIZ: 0.5, EXAM: 0.5 })).toBeCloseTo(50, 5)
  })

  it("handles zero max scores safely", () => {
    expect(weightedAverage([{ type: "QUIZ", score: 0, maxScore: 0 }])).toBe(0)
    expect(weightedAverage([])).toBe(0)
  })
})

describe("letter grades and GPA", () => {
  it("maps percentages to letter bands", () => {
    expect(letterFromPct(96)).toBe("A+")
    expect(letterFromPct(90)).toBe("A")
    expect(letterFromPct(85)).toBe("B+")
    expect(letterFromPct(59)).toBe("F")
  })

  it("maps percentages to a 4.0 GPA scale", () => {
    expect(gpaFromPct(95)).toBe(4.0)
    expect(gpaFromPct(82)).toBeCloseTo(3.3, 5)
    expect(gpaFromPct(0)).toBe(0)
    expect(gpaFromPct(null)).toBe(0)
  })

  it("clamps out-of-range values", () => {
    expect(letterFromPct(120)).toBe("A+")
    expect(letterFromPct(-5)).toBe("F")
  })
})

describe("deterministic shuffling", () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8]

  it("produces the same order for the same seed", () => {
    expect(shuffleWithSeed(items, 42)).toEqual(shuffleWithSeed(items, 42))
  })

  it("keeps all elements across shuffles", () => {
    const shuffled = shuffleWithSeed(items, 7)
    expect([...shuffled].sort((a, b) => a - b)).toEqual(items)
  })

  it("mulberry32 stays within [0, 1)", () => {
    const rand = mulberry32(123)
    for (let i = 0; i < 100; i++) {
      const v = rand()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })
})
