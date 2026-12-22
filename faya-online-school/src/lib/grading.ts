// Pure grading utilities for Phase 6 (LMS & examinations).
// Everything here is side-effect free so it can be unit-tested directly
// (tests/grading.test.ts) and reused by API routes and report-card generation.

export const QUESTION_TYPES = ["MCQ", "TRUE_FALSE", "SHORT_ANSWER", "ESSAY"] as const
export type QuestionType = (typeof QUESTION_TYPES)[number]

/** Auto-gradable types: everything except ESSAY, which needs a teacher. */
export function isAutoGradable(type: string): boolean {
  return type === "MCQ" || type === "TRUE_FALSE" || type === "SHORT_ANSWER"
}

/** Question bank rows store options as a JSON array string. */
export function parseOptions(options: string | null): string[] {
  if (!options) return []
  try {
    const parsed = JSON.parse(options)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

/** The option value a correct answer must match (MCQ/TRUE_FALSE store an index). */
export function correctOptionValue(options: string | null, correctAnswer: string | null): string | null {
  if (correctAnswer === null || correctAnswer === undefined || correctAnswer === "") return null
  const opts = parseOptions(options)
  const idx = Number(correctAnswer)
  if (opts.length === 0) return null
  if (Number.isInteger(idx) && idx >= 0 && idx < opts.length) return opts[idx]
  return opts.includes(correctAnswer) ? correctAnswer : null
}

/** Loose text comparison for SHORT_ANSWER: trimmed, lower-cased, spaces collapsed. */
export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

export type GradableQuestion = {
  id: string
  type: string
  options: string | null
  correctAnswer: string | null
  points: number
}

export type PerQuestionOutcome = {
  awarded: number
  max: number
  correct: boolean | null // null = needs manual grading
}

export type AutoGradeResult = {
  perQuestion: Record<string, PerQuestionOutcome>
  objectiveScore: number
  objectiveMax: number
  manualMax: number
  needsManual: boolean
}

/**
 * Grade an answer map against the exam's questions.
 * Answers are stored per ExamQuestion id as the submitted option value
 * (MCQ/TRUE_FALSE) or raw text (SHORT_ANSWER/ESSAY).
 */
export function autoGrade(questions: GradableQuestion[], answers: Record<string, string>): AutoGradeResult {
  const perQuestion: Record<string, PerQuestionOutcome> = {}
  let objectiveScore = 0
  let objectiveMax = 0
  let manualMax = 0
  let needsManual = false

  for (const q of questions) {
    const points = Math.max(0, q.points)
    const answer = (answers[q.id] ?? "").trim()

    if (!isAutoGradable(q.type)) {
      // ESSAY (and any unknown type): teacher-graded.
      needsManual = true
      manualMax += points
      perQuestion[q.id] = { awarded: 0, max: points, correct: null }
      continue
    }

    objectiveMax += points
    if (!answer) {
      perQuestion[q.id] = { awarded: 0, max: points, correct: false }
      continue
    }
    let correct: boolean
    if (q.type === "SHORT_ANSWER") {
      const expected = (q.correctAnswer ?? "").trim()
      correct = expected.length > 0 && normalizeText(answer) === normalizeText(expected)
    } else {
      const expected = correctOptionValue(q.options, q.correctAnswer)
      correct = expected !== null && answer === expected
    }
    const awarded = correct ? points : 0
    objectiveScore += awarded
    perQuestion[q.id] = { awarded, max: points, correct }
  }

  return { perQuestion, objectiveScore, objectiveMax, manualMax, needsManual }
}

// ---------------------------------------------------------------------------
// Weighted averages, letter grades and GPA (4.0 scale)
// ---------------------------------------------------------------------------

export type WeightedRecord = { type: string; score: number; maxScore: number }

/**
 * Weighted term average in percent (0-100).
 * Percentages are averaged within each assessment type first, then types are
 * combined with the configured weights (missing types are skipped and the
 * weights of present types are re-normalized). Without weights this is the
 * plain mean of all record percentages.
 */
export function weightedAverage(records: WeightedRecord[], weights?: Record<string, number> | null): number {
  if (records.length === 0) return 0
  const byType = new Map<string, { sum: number; count: number }>()
  for (const r of records) {
    const pct = r.maxScore <= 0 ? 0 : (r.score / r.maxScore) * 100
    const agg = byType.get(r.type) ?? { sum: 0, count: 0 }
    agg.sum += pct
    agg.count += 1
    byType.set(r.type, agg)
  }
  const entries = [...byType.entries()].map(([type, agg]) => ({ type, pct: agg.sum / agg.count }))

  if (!weights || Object.keys(weights).length === 0) {
    return entries.reduce((sum, e) => sum + e.pct, 0) / entries.length
  }
  const applicable = entries.map((e) => ({ ...e, weight: weights[e.type] ?? 0 })).filter((e) => e.weight > 0)
  if (applicable.length === 0) {
    return entries.reduce((sum, e) => sum + e.pct, 0) / entries.length
  }
  const totalWeight = applicable.reduce((sum, e) => sum + e.weight, 0)
  return applicable.reduce((sum, e) => sum + e.pct * e.weight, 0) / totalWeight
}

export const GRADE_BANDS: { min: number; letter: string; gpa: number }[] = [
  { min: 95, letter: "A+", gpa: 4.0 },
  { min: 90, letter: "A", gpa: 4.0 },
  { min: 85, letter: "B+", gpa: 3.7 },
  { min: 80, letter: "B", gpa: 3.3 },
  { min: 75, letter: "C+", gpa: 3.0 },
  { min: 70, letter: "C", gpa: 2.7 },
  { min: 65, letter: "D+", gpa: 2.3 },
  { min: 60, letter: "D", gpa: 2.0 },
  { min: 0, letter: "F", gpa: 0.0 },
]

/** Letter grade for a percentage (clamped to 0-100). */
export function letterFromPct(pct: number | null | undefined): string {
  const p = Math.max(0, Math.min(100, pct ?? 0))
  return GRADE_BANDS.find((b) => p >= b.min)?.letter ?? "F"
}

/** GPA (4.0 scale) for a percentage. */
export function gpaFromPct(pct: number | null | undefined): number {
  const p = Math.max(0, Math.min(100, pct ?? 0))
  return GRADE_BANDS.find((b) => p >= b.min)?.gpa ?? 0
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

// ---------------------------------------------------------------------------
// Deterministic shuffling for exam delivery
// ---------------------------------------------------------------------------

/** mulberry32 PRNG — small, fast, deterministic for a given integer seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fisher-Yates shuffle (returns a copy) driven by a seeded PRNG. */
export function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const out = [...items]
  const rand = mulberry32(seed)
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Per-attempt option order: returns, for each option, the shuffled display
 * list. Answers are stored as option *values*, so re-shuffling between saves
 * never corrupts grading.
 */
export function shuffleOptionsForAttempt(options: string[], seed: number): string[] {
  return shuffleWithSeed(options, seed)
}
