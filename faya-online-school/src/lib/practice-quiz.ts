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
}

/**
 * Pure selection: balance across the weak subjects first (one question per
 * weak subject per round, shuffled each round), then fill from the rest of
 * the pool. Deterministic given an injected rng.
 */
export function selectPracticeQuestions(
  pool: PoolQuestion[],
  weakSubjectIds: string[],
  count: number,
  rng: () => number = Math.random
): PoolQuestion[] {
  const weakSet = new Set(weakSubjectIds)
  const weak = pool.filter((q) => q.subjectId !== null && weakSet.has(q.subjectId))
  const others = pool.filter((q) => q.subjectId === null || !weakSet.has(q.subjectId))

  // Group weak questions by subject and interleave one per subject per round.
  const bySubject = new Map<string, PoolQuestion[]>()
  for (const q of shuffled(weak, rng)) {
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

  return [...ordered.slice(0, count), ...shuffled(others, rng)].slice(0, Math.max(0, count))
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

  const [weak, poolRows] = await Promise.all([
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
            subject: { select: { name: true, nameAr: true } },
          },
        })
      : Promise.resolve([]),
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

  const selected = selectPracticeQuestions(
    pool.map((q) => ({ id: q.id, subjectId: q.subjectId, points: q.points, text: q.text, textAr: q.textAr, options: q.options })),
    weak.map((w) => w.subjectId),
    count,
    rng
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
  }
}
