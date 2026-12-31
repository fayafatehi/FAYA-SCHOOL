// FUT-05 batch 1: adaptive practice quiz builder.
//
// Like FUT-04, the app has no LLM credentials, so "AI-assisted" here is an
// honest deterministic algorithm: it selects MCQs from the existing bilingual
// question bank, preferring the student's weakest subjects (same GradeRecord
// rule as the study coach, avg % < 70), and grades submissions server-side so
// correct answers never leave the API on the generate call.
//
// Practice reveals answers, so it only ever touches questions that a teacher
// marked for practice and that no exam uses. practicePoolWhere() is that rule;
// building and grading both go through it.
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { parseOptions } from "@/lib/grading"

export interface PracticeQuestion {
  id: string
  text: string
  textAr: string | null
  options: string[]
  points: number
  subjectName: string
  subjectNameAr: string
}

export interface PracticeQuiz {
  questions: PracticeQuestion[]
  weakSubjectNames: string[]
  weakSubjectNamesAr: string[]
  poolSize: number
  /// How many of the chosen questions are being re-asked because the student
  /// got them wrong last time (spaced repetition at work).
  reviewCount: number
  /// Batch 4 — the band this quiz aims at, from the student's practice
  /// accuracy; null while there is no history to sequence by.
  difficulty: DifficultyBand | null
}

export interface PracticeGrade {
  earned: number
  total: number
  perQuestion: {
    questionId: string
    correct: boolean
    correctIndex: number | null
    correctText: string | null
  }[]
}

function shuffled<T>(items: T[], rng: () => number): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export interface PoolQuestion {
  id: string
  subjectId: string | null
  points: number
  text: string
  textAr: string | null
  options: string[]
  difficulty?: string | null
}

/** C6 — the spaced-repetition ladder: a wrong answer comes back after 1 day,
 * a right one after 3 days, the next right one after 7 days, and then the
 * question is learned. A wrong answer starts again at 1 day. */
export const REPEAT_DAYS = [1, 3, 7] as const

export interface QuestionSchedule {
  /** Show it in the next quiz (fresh questions are always due). */
  due: boolean
  /** Learned — never shown again automatically. */
  learned: boolean
  lastCorrect: boolean | null
  /** When it becomes due; null for fresh questions and learned ones. */
  dueAt: Date | null
  /** How many consecutive right answers since the last wrong one. */
  consecutiveRight: number
}

const DAY_MS = 86_400_000

/** Pure schedule derivation from one question's attempts (any order). */
export function questionSchedule(
  attempts: { correct: boolean; submittedAt: Date }[],
  now: Date
): QuestionSchedule {
  if (attempts.length === 0) {
    return { due: true, learned: false, lastCorrect: null, dueAt: null, consecutiveRight: 0 }
  }
  const sorted = [...attempts].sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime())
  const last = sorted[sorted.length - 1]
  // Consecutive right answers since the last wrong one (or since the start).
  let consecutiveRight = 0
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (!sorted[i].correct) break
    consecutiveRight++
  }
  if (consecutiveRight >= REPEAT_DAYS.length) {
    return { due: false, learned: true, lastCorrect: last.correct, dueAt: null, consecutiveRight }
  }
  const dueAt = new Date(last.submittedAt.getTime() + REPEAT_DAYS[consecutiveRight] * DAY_MS)
  return { due: now.getTime() >= dueAt.getTime(), learned: false, lastCorrect: last.correct, dueAt, consecutiveRight }
}

/** C6 — every question's schedule, worked out from the saved attempts. */
export async function getQuestionSchedules(studentId: string, now: Date = new Date()): Promise<Map<string, QuestionSchedule>> {
  const rows = await db.practiceQuizAttempt.findMany({
    where: { studentId },
    orderBy: { submittedAt: "asc" },
    select: { questionId: true, correct: true, submittedAt: true },
  })
  const byQuestion = new Map<string, { correct: boolean; submittedAt: Date }[]>()
  for (const r of rows) {
    const arr = byQuestion.get(r.questionId) ?? []
    arr.push({ correct: r.correct, submittedAt: r.submittedAt })
    byQuestion.set(r.questionId, arr)
  }
  const map = new Map<string, QuestionSchedule>()
  for (const [questionId, attempts] of byQuestion) {
    map.set(questionId, questionSchedule(attempts, now))
  }
  return map
}

/** Weak subjects first (one question per weak subject per round, shuffled),
 * then the rest shuffled. With a difficulty band (batch 4) the band-matching
 * questions come first inside each group, before the shuffle — so a quiz of
 * size N from a bigger pool fills with band questions. Deterministic given an
 * injected rng; band null shuffles exactly as before (rng consumption
 * unchanged, the no-history rule). */
function interleaveBySubject(
  items: PoolQuestion[],
  weakSubjectIds: string[],
  rng: () => number,
  band?: DifficultyBand | null
): PoolQuestion[] {
  const weakSet = new Set(weakSubjectIds)
  const weak = items.filter((q) => q.subjectId !== null && weakSet.has(q.subjectId))
  const others = items.filter((q) => q.subjectId === null || !weakSet.has(q.subjectId))

  const bySubject = new Map<string, PoolQuestion[]>()
  for (const q of bandOrder(weak, band, rng)) {
    const key = q.subjectId as string
    bySubject.set(key, [...(bySubject.get(key) ?? []), q])
  }
  const ordered: PoolQuestion[] = []
  let round = 0
  while (ordered.length < weak.length) {
    let added = false
    for (const bucket of bySubject.values()) {
      if (round < bucket.length) {
        ordered.push(bucket[round])
        added = true
      }
    }
    if (!added) break
    round += 1
  }
  return [...ordered, ...bandOrder(others, band, rng)]
}

/**
 * Pure selection. Without schedules this is exactly the batch-1 behaviour:
 * balance across the weak subjects first, then fill from the rest of the pool.
 * With schedules, ONLY questions whose day has come are shown — a wrong one
 * returns 1 day after the wrong answer, then 3, then 7, and learned ones
 * never return — even when that makes the quiz shorter. With a difficulty
 * band (batch 4, only when the student has attempt history) the band-matching
 * questions are picked first inside that order. Deterministic given an
 * injected rng.
 */
export function selectPracticeQuestions(
  pool: PoolQuestion[],
  weakSubjectIds: string[],
  count: number,
  rng: () => number = Math.random,
  schedules?: Map<string, QuestionSchedule>,
  band?: DifficultyBand | null
): PoolQuestion[] {
  if (!schedules || schedules.size === 0) {
    return interleaveBySubject(pool, weakSubjectIds, rng, band ?? null).slice(0, Math.max(0, count))
  }
  const due = pool.filter((q) => schedules.get(q.id)?.due ?? true)
  return interleaveBySubject(due, weakSubjectIds, rng, band ?? null).slice(0, Math.max(0, count))
}

const DIFFICULTY_RANK: Record<string, number> = { EASY: 0, MEDIUM: 1, HARD: 2 }

/**
 * FUT-05 batch 2 — easy first: a stable sort of the chosen questions by
 * difficulty (EASY → MEDIUM → HARD; anything unknown counts as MEDIUM), so a
 * quiz ramps up instead of bouncing around. Ties keep the selection order.
 */
export function orderQuestionsByDifficulty<T extends { difficulty?: string | null }>(questions: T[]): T[] {
  return questions
    .map((q, i) => ({ q, i, rank: DIFFICULTY_RANK[(q.difficulty ?? "").toUpperCase()] ?? 1 }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.q)
}

// ---------------------------------------------------------------------------
// FUT-05 batch 4 — difficulty sequencing across attempts: the quiz aims at the
// student's demonstrated practice accuracy, so struggling students get an
// easier round (confidence first) and strong students a harder one. All pure
// parts are unit-tested; with no attempt history nothing changes at all —
// selection and rng consumption stay byte-identical to the batch-1 behaviour.
// ---------------------------------------------------------------------------

export type DifficultyBand = "EASY" | "MEDIUM" | "HARD"

/**
 * Practice accuracy → the band the next quiz should aim at.
 * null accuracy (no answered questions yet) → null: no preference, the
 * selection behaves exactly as before.
 *   < 40%  → EASY   (rebuild confidence on the weak material)
 *   ≤ 75%  → MEDIUM (working at level)
 *   > 75%  → HARD   (ready for more)
 */
export function chooseDifficultyBand(accuracy: number | null): DifficultyBand | null {
  if (accuracy === null) return null
  if (accuracy < 0.4) return "EASY"
  if (accuracy <= 0.75) return "MEDIUM"
  return "HARD"
}

/** Pure accuracy from attempt rows; null when nothing was ever answered. */
export function practiceAccuracyOf(attempts: { correct: boolean }[]): number | null {
  if (attempts.length === 0) return null
  return attempts.filter((a) => a.correct).length / attempts.length
}

/** The student's overall practice accuracy from the saved attempts. */
export async function getPracticeAccuracy(studentId: string): Promise<number | null> {
  const rows = await db.practiceQuizAttempt.findMany({
    where: { studentId },
    select: { correct: true },
  })
  return practiceAccuracyOf(rows)
}

/**
 * Stable reorder: the questions matching the band first, then the rest —
 * each group shuffled with the same rng. Unknown difficulty counts as
 * MEDIUM, matching the rank fallback. band null = the plain shuffle.
 */
function bandOrder<T extends { difficulty?: string | null }>(items: T[], band: DifficultyBand | null | undefined, rng: () => number): T[] {
  if (!band) return shuffled(items, rng)
  const rankOf = (q: T) => DIFFICULTY_RANK[(q.difficulty ?? "").toUpperCase()] ?? 1
  const target = DIFFICULTY_RANK[band]
  const inBand = items.filter((q) => rankOf(q) === target)
  const rest = items.filter((q) => rankOf(q) !== target)
  return [...shuffled(inBand, rng), ...shuffled(rest, rng)]
}



/**
 * Pure grading: correctAnswer is the option index as a string (question-bank
 * convention). Server-side only — the generate endpoint never returns it.
 */
export function gradePracticeAnswers(
  questions: { id: string; correctAnswer: string; options: string[]; points: number }[],
  answers: Record<string, string>
): PracticeGrade {
  let earned = 0
  let total = 0
  const perQuestion: PracticeGrade["perQuestion"] = []
  for (const q of questions) {
    total += q.points
    const correctIndex = /^\d+$/.test(q.correctAnswer) && Number(q.correctAnswer) < q.options.length ? Number(q.correctAnswer) : null
    // A corrupt stored index (out of range) can never award a point.
    const correct = answers[q.id] !== undefined && correctIndex !== null && answers[q.id] === q.correctAnswer
    if (correct) earned += q.points
    perQuestion.push({
      questionId: q.id,
      correct,
      correctIndex,
      correctText: correctIndex !== null ? (q.options[correctIndex] ?? null) : null,
    })
  }
  return { earned, total, perQuestion }
}

export interface WeakSubject {
  subjectId: string
  name: string
  nameAr: string
  avgPct: number
}

/** Weakest graded subjects for a student (avg % < 70), same rule as the study coach. */
export async function getWeakSubjects(studentId: string): Promise<WeakSubject[]> {
  const records = await db.gradeRecord.findMany({
    where: { studentId },
    select: {
      score: true,
      maxScore: true,
      classSubject: { select: { subjectId: true, subject: { select: { name: true, nameAr: true } } } },
    },
  })
  const bySubject = new Map<string, { name: string; nameAr: string; sum: number; n: number }>()
  for (const r of records) {
    if (r.maxScore <= 0) continue
    const key = r.classSubject.subjectId
    const cur = bySubject.get(key) ?? {
      name: r.classSubject.subject.name,
      nameAr: r.classSubject.subject.nameAr,
      sum: 0,
      n: 0,
    }
    cur.sum += (r.score / r.maxScore) * 100
    cur.n += 1
    bySubject.set(key, cur)
  }
  return [...bySubject.entries()]
    .map(([subjectId, s]) => ({ subjectId, name: s.name, nameAr: s.nameAr, avgPct: Math.round((s.sum / s.n) * 10) / 10 }))
    .filter((s) => s.avgPct < 70)
    .sort((a, b) => a.avgPct - b.avgPct)
    .slice(0, 2)
}

export interface PracticeScope {
  schoolId: string
  subjectIds: string[]
}

/** The school and class subjects whose questions a student may practise. */
export async function getPracticeScope(studentId: string): Promise<PracticeScope | null> {
  const student = await db.student.findUnique({
    where: { id: studentId },
    select: { schoolId: true, currentClass: { select: { classSubjects: { select: { subjectId: true } } } } },
  })
  if (!student?.currentClass) return null
  return {
    schoolId: student.schoolId,
    subjectIds: [...new Set(student.currentClass.classSubjects.map((cs) => cs.subjectId))],
  }
}

/** Questions a student in this scope may be given, and may have graded. */
export function practicePoolWhere(scope: PracticeScope): Prisma.QuestionBankWhereInput {
  return {
    schoolId: scope.schoolId,
    subjectId: { in: scope.subjectIds },
    type: "MCQ",
    options: { not: null },
    correctAnswer: { not: null },
    practiceAllowed: true,
    examQuestions: { none: {} },
  }
}

/**
 * Grade answers to questions this student was given. Questions that stopped
 * being available since (used in an exam, practice turned off, class changed)
 * are listed in `withdrawn`: no score, and no answer revealed.
 */
export async function gradePracticeQuiz(
  studentId: string,
  answers: Record<string, string>
): Promise<PracticeGrade & { withdrawn: string[] }> {
  const ids = Object.keys(answers)
  const scope = await getPracticeScope(studentId)
  const rows = scope
    ? await db.questionBank.findMany({
        where: { AND: [practicePoolWhere(scope), { id: { in: ids } }] },
        select: { id: true, correctAnswer: true, options: true, points: true },
      })
    : []
  const graded = gradePracticeAnswers(
    rows.map((r) => ({ id: r.id, correctAnswer: r.correctAnswer as string, options: parseOptions(r.options), points: r.points })),
    answers
  )
  const available = new Set(rows.map((r) => r.id))
  return { ...graded, withdrawn: ids.filter((id) => !available.has(id)) }
}

/**
 * Build a practice quiz for one student: MCQs from the school's question bank
 * cleared for practice in the student's class subjects, preferring weak subjects. Returns
 * sanitized questions (no correctAnswer).
 */
export async function buildPracticeQuiz(
  studentId: string,
  count = 5,
  rng: () => number = Math.random
): Promise<PracticeQuiz> {
  const scope = await getPracticeScope(studentId)

  const [weak, poolRows, schedules, accuracy] = await Promise.all([
    scope ? getWeakSubjects(studentId) : Promise.resolve([]),
    scope
      ? db.questionBank.findMany({
          where: practicePoolWhere(scope),
          select: {
            id: true,
            subjectId: true,
            points: true,
            text: true,
            textAr: true,
            options: true,
            correctAnswer: true,
            difficulty: true,
            subject: { select: { name: true, nameAr: true } },
          },
        })
      : Promise.resolve([]),
    getQuestionSchedules(studentId),
    getPracticeAccuracy(studentId),
  ])

  const pool = poolRows
    .map((q) => ({ ...q, options: parseOptions(q.options) }))
    .filter(
      (q) =>
        q.subjectId !== null &&
        q.subject !== null &&
        q.correctAnswer !== null &&
        q.options.length >= 2 &&
        /^\d+$/.test(q.correctAnswer) &&
        Number(q.correctAnswer) < q.options.length
    )

  const band = chooseDifficultyBand(accuracy)
  const selected = orderQuestionsByDifficulty(
    selectPracticeQuestions(
      pool.map((q) => ({ id: q.id, subjectId: q.subjectId, points: q.points, text: q.text, textAr: q.textAr, options: q.options, difficulty: q.difficulty })),
      weak.map((w) => w.subjectId),
      count,
      rng,
      schedules,
      band
    )
  )
  const byId = new Map(pool.map((q) => [q.id, q]))

  return {
    questions: selected.map((q) => {
      const full = byId.get(q.id)!
      return {
        id: q.id,
        text: full.text,
        textAr: full.textAr,
        options: full.options,
        points: full.points,
        subjectName: full.subject?.name ?? "",
        subjectNameAr: full.subject?.nameAr ?? "",
      }
    }),
    weakSubjectNames: weak.map((w) => w.name),
    weakSubjectNamesAr: weak.map((w) => w.nameAr),
    poolSize: pool.length,
    reviewCount: selected.filter((q) => schedules.get(q.id)?.lastCorrect === false).length,
    difficulty: band,
  }
}
