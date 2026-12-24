import { selectPracticeQuestions, gradePracticeAnswers, type PoolQuestion } from "@/lib/practice-quiz"

// FUT-05 batch 1: pure selection + grading — same pool in, deterministic set out.
const q = (id: string, subjectId: string | null, correctAnswer = "0"): PoolQuestion & { correctAnswer: string } => ({
  id,
  subjectId,
  correctAnswer,
  points: 1,
  text: `Q ${id}`,
  textAr: null,
  options: ["a", "b", "c"],
})

// Deterministic rng that always swaps with element 0 — good enough to prove
// the shuffle path executes without affecting the ordering assertions.
const rng = () => 0.999999

describe("practice quiz selection (FUT-05 batch 1)", () => {
  it("prefers weak subjects over the rest of the pool", () => {
    const pool = [q("w1", "math"), q("o1", "art"), q("o2", "art"), q("o3", "art")]
    const picked = selectPracticeQuestions(pool, ["math"], 2, rng)
    expect(picked[0].id).toBe("w1")
    expect(picked).toHaveLength(2)
  })

  it("balances across multiple weak subjects one per round", () => {
    const pool = [q("m1", "math"), q("m2", "math"), q("p1", "physics"), q("p2", "physics")]
    const picked = selectPracticeQuestions(pool, ["math", "physics"], 3, rng)
    expect(picked.slice(0, 2).map((x) => x.subjectId).sort()).toEqual(["math", "physics"])
    expect(picked).toHaveLength(3)
  })

  it("caps at the requested count and degrades to the full pool when short", () => {
    const pool = [q("a", "math"), q("b", "math"), q("c", "art")]
    expect(selectPracticeQuestions(pool, [], 2, rng)).toHaveLength(2)
    expect(selectPracticeQuestions([q("only", "art")], ["math"], 5, rng)).toHaveLength(1)
  })

  it("keeps order deterministic for a fixed rng", () => {
    const pool = [q("1", "math"), q("2", "math"), q("3", "math")]
    const first = selectPracticeQuestions(pool, [], 3, rng)
    const second = selectPracticeQuestions(pool, [], 3, rng)
    expect(first.map((x) => x.id)).toEqual(second.map((x) => x.id))
  })

  it("returns an empty set for an empty pool or non-positive count", () => {
    expect(selectPracticeQuestions([], ["math"], 5, rng)).toEqual([])
    expect(selectPracticeQuestions([q("x", "math")], ["math"], 0, rng)).toEqual([])
  })
})

describe("practice quiz grading (FUT-05 batch 1)", () => {
  const questions = [
    { id: "q1", correctAnswer: "1", options: ["a", "b", "c"], points: 2 },
    { id: "q2", correctAnswer: "0", options: ["x", "y"], points: 3 },
  ]

  it("scores fully correct submissions with per-question feedback", () => {
    const r = gradePracticeAnswers(questions, { q1: "1", q2: "0" })
    expect(r.earned).toBe(5)
    expect(r.total).toBe(5)
    expect(r.perQuestion.every((p) => p.correct)).toBe(true)
    expect(r.perQuestion[0].correctText).toBe("b")
    expect(r.perQuestion[1].correctText).toBe("x")
  })

  it("marks wrong answers and reveals the correct option text", () => {
    const r = gradePracticeAnswers(questions, { q1: "2", q2: "1" })
    expect(r.earned).toBe(0)
    expect(r.perQuestion[0].correctText).toBe("b")
    expect(r.perQuestion[1].correctText).toBe("x")
  })

  it("treats unanswered questions as incorrect but still grades them", () => {
    const r = gradePracticeAnswers(questions, { q1: "1" })
    expect(r.earned).toBe(2)
    expect(r.total).toBe(5)
    expect(r.perQuestion[1].correct).toBe(false)
  })

  it("handles an out-of-range stored answer index gracefully", () => {
    const r = gradePracticeAnswers([{ id: "bad", correctAnswer: "9", options: ["a", "b"], points: 1 }], { bad: "9" })
    expect(r.earned).toBe(0)
    expect(r.perQuestion[0].correctIndex).toBeNull()
    expect(r.perQuestion[0].correctText).toBeNull()
  })

  it("grades an empty submission as zero without crashing", () => {
    const r = gradePracticeAnswers(questions, {})
    expect(r.earned).toBe(0)
    expect(r.total).toBe(5)
  })
})
