// Examination delivery (Phase 6): students start an attempt, answers are
// saved continuously, and the server owns the clock — duration is enforced
// from startedAt, never from the client.
//
// Security controls:
//  - questions/answers never include correctAnswer during delivery;
//  - only students of the exam's class can start it, before it closes and
//    while they have attempts left;
//  - one active attempt per student (resume instead of restart);
//  - option order is per-attempt (answers stored as option values, so
//    re-shuffling between saves cannot corrupt grading);
//  - saves and submissions past the deadline are refused (30s network grace).
import { z } from "zod"
import type { NextResponse } from "next/server"
import type { Exam, ExamResult } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentIdForSession } from "@/lib/exams"
import { GRACE_MS, answersSchema, attemptDeadline, loadMeta, mergeAnswers, startProblem } from "@/lib/exam-attempt"
import { activeClassForStudent } from "@/lib/portal"
import { parseOptions, shuffleWithSeed } from "@/lib/grading"

const saveSchema = z.object({ answers: answersSchema })

type AttemptContext =
  | { ok: false; response: NextResponse }
  | {
      ok: true
      exam: Exam & { questions: { id: string; orderIndex: number; points: number; questionBank: (ExamMetaSource & { id: string }) | null }[] }
      active: ExamResult | null
    }

interface ExamMetaSource {
  id: string
  type: string
  text: string
  textAr: string | null
  options: string | null
  correctAnswer: string | null
  points: number
}

async function loadAttemptContext(examId: string, studentId: string): Promise<AttemptContext> {
  const exam = await db.exam.findUnique({
    where: { id: examId },
    include: {
      questions: {
        orderBy: { orderIndex: "asc" },
        include: { questionBank: true },
      },
    },
  })
  if (!exam) return { ok: false, response: fail("NOT_FOUND", "Exam not found", 404) }
  const active = await db.examResult.findFirst({
    where: { examId, studentId, status: "IN_PROGRESS" },
    orderBy: { attemptNo: "desc" },
  })
  return { ok: true, exam, active }
}

/** GET /api/v1/exams/[id]/attempt — resume an in-progress attempt. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) return fail("FORBIDDEN", "Only students take exams online", 403)
    const studentId = await studentIdForSession(g.session.sub)
    if (!studentId) return fail("FORBIDDEN", "No student profile linked", 403)
    const { id } = await ctx.params

    const ctxData = await loadAttemptContext(id, studentId)
    if (!ctxData.ok) return ctxData.response
    const { exam, active } = ctxData
    if (!active) return ok({ active: false })

    const meta = loadMeta(active.answers)
    const deadline = attemptDeadline(active.startedAt, exam)
    const remainingSeconds = Math.max(0, Math.floor((deadline.getTime() - Date.now()) / 1000))

    const orderedIds = meta.order ?? exam.questions.map((q) => q.id)
    const byId = new Map(exam.questions.map((q) => [q.id, q]))
    const questions = orderedIds
      .map((eqId) => byId.get(eqId))
      .filter((q): q is NonNullable<typeof q> => !!q && !!q.questionBank)
      .map((q) => {
        const qb = q.questionBank!
        const baseOptions = parseOptions(qb.options)
        const displayOptions =
          exam.shuffleOptions && meta.optionOrder?.[q.id] ? meta.optionOrder[q.id] : baseOptions
        return {
          id: q.id,
          type: qb.type,
          text: qb.text,
          textAr: qb.textAr,
          options: displayOptions,
          points: q.points,
        }
      })

    return ok({
      active: true,
      attemptId: active.id,
      attemptNo: active.attemptNo,
      startedAt: active.startedAt,
      remainingSeconds,
      serverTime: new Date().toISOString(),
      durationMin: exam.durationMin,
      questions,
      answers: meta.answers,
    })
  })
}

/** POST /api/v1/exams/[id]/attempt — start (or resume) an attempt. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) return fail("FORBIDDEN", "Only students take exams online", 403)
    const studentId = await studentIdForSession(g.session.sub)
    if (!studentId) return fail("FORBIDDEN", "No student profile linked", 403)
    const { id } = await ctx.params

    const ctxData = await loadAttemptContext(id, studentId)
    if (!ctxData.ok) return ctxData.response
    const { exam, active } = ctxData

    if (active) return fail("ATTEMPT_ACTIVE", "An attempt is already in progress", 409)

    const [classRoom, attemptsUsed, last] = await Promise.all([
      activeClassForStudent(studentId),
      db.examResult.count({ where: { examId: id, studentId } }),
      db.examResult.findFirst({ where: { examId: id, studentId }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true } }),
    ])
    const problem = startProblem(exam, { classRoomId: classRoom?.id ?? null, attemptsUsed })
    if (problem) return fail(problem.code, problem.message, problem.status, problem.details)
    // Two tabs starting at once get the same number, and the database keeps one.
    const attemptNo = (last?.attemptNo ?? 0) + 1

    // Per-attempt question/option order (stored so GET can rebuild the view).
    const seed = (attemptNo * 1000003 + exam.examDate.getTime()) >>> 0
    let ordered = exam.questions
    if (exam.shuffleQuestions) ordered = shuffleWithSeed(ordered, seed)
    const order = ordered.map((q) => q.id)
    const optionOrder: Record<string, string[]> = {}
    if (exam.shuffleOptions) {
      ordered.forEach((q, i) => {
        const opts = parseOptions(q.questionBank?.options ?? null)
        if (opts.length > 0) optionOrder[q.id] = shuffleWithSeed(opts, seed + i + 1)
      })
    }

    const started = await db.examResult.create({
      data: {
        examId: id,
        studentId,
        attemptNo,
        status: "IN_PROGRESS",
        startedAt: new Date(),
        answers: JSON.stringify({ answers: {}, order, optionOrder }),
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "ExamAttempt",
      entityId: started.id,
      meta: { examId: id, attemptNo },
      ip: getClientIp(req),
    })

    // Reuse GET to build the delivery payload without leaking answers.
    const url = new URL(req.url)
    const view = await GET(new Request(url.origin + url.pathname, { headers: req.headers }), ctx)
    return view
  })
}

/** PATCH /api/v1/exams/[id]/attempt — incremental answer saving. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) return fail("FORBIDDEN", "Only students take exams online", 403)
    const studentId = await studentIdForSession(g.session.sub)
    if (!studentId) return fail("FORBIDDEN", "No student profile linked", 403)
    const { id } = await ctx.params

    const ctxData = await loadAttemptContext(id, studentId)
    if (!ctxData.ok) return ctxData.response
    const { exam, active } = ctxData
    if (!active) return fail("NOT_FOUND", "No active attempt", 404)

    const deadline = attemptDeadline(active.startedAt, exam)
    if (Date.now() > deadline.getTime() + GRACE_MS) {
      return fail("EXAM_TIME_EXPIRED", "Exam time is over — submit your attempt", 409)
    }

    const body = saveSchema.parse(await req.json())
    const meta = loadMeta(active.answers)
    mergeAnswers(meta, body.answers, exam.questions.map((q) => q.id))
    // A save that arrives after the submission must not change it.
    const saved = await db.examResult.updateMany({
      where: { id: active.id, status: "IN_PROGRESS" },
      data: { answers: JSON.stringify(meta) },
    })
    if (saved.count === 0) return fail("NOT_FOUND", "No active attempt", 404)

    return ok({ saved: true, savedCount: Object.keys(meta.answers).length })
  })
}
