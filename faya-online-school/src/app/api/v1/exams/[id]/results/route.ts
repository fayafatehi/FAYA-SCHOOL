// Manual grading queue + results (Phase 6): teachers review submitted
// attempts, grade essay/short answers per question, and publish results to
// students and parents.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { assertExamManage } from "@/lib/exams"
import { letterFromPct } from "@/lib/grading"

const gradeSchema = z.object({
  studentId: z.string().min(1),
  attemptNo: z.number().int().min(1).optional(),
  scores: z.record(z.string(), z.number().min(0)), // examQuestionId -> manual points
  scoreOverride: z.number().min(0).optional(),
})

const listSchema = z.object({
  studentId: z.string().min(1).optional(),
  attemptNo: z.number().int().min(1).optional(),
})

/** GET /api/v1/exams/[id]/results — grading queue and result list (managers). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:grade")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({
      where: { id },
      include: {
        questions: { orderBy: { orderIndex: "asc" }, include: { questionBank: true } },
      },
    })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)

    const url = new URL(req.url)
    const parsed = listSchema.safeParse(Object.fromEntries(url.searchParams.entries()))
    const filter = parsed.success ? parsed.data : {}

    const results = await db.examResult.findMany({
      where: { examId: id, ...(filter.studentId ? { studentId: filter.studentId } : {}) },
      orderBy: [{ studentId: "asc" }, { attemptNo: "desc" }],
      include: { student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } } },
    })

    // When a single student is requested, include their saved answers so the
    // grading UI can show essay/short answers next to each question.
    function parsedAnswers(raw: string | null): Record<string, string> {
      if (!raw) return {}
      try {
        const parsed = JSON.parse(raw) as { answers?: Record<string, string> } & Record<string, unknown>
        if (parsed.answers && typeof parsed.answers === "object") return parsed.answers
        return parsed as unknown as Record<string, string>
      } catch {
        return {}
      }
    }

    return ok({
      items: results.map((r) => ({
        id: r.id,
        attemptNo: r.attemptNo,
        status: r.status,
        score: r.score,
        objectiveScore: r.objectiveScore,
        grade: r.grade,
        published: r.published,
        startedAt: r.startedAt,
        submittedAt: r.submittedAt,
        gradedAt: r.gradedAt,
        student: { id: r.student.id, fullName: r.student.fullName, fullNameAr: r.student.fullNameAr, studentNo: r.student.studentNo },
        needsGrading: r.status === "SUBMITTED" && r.score === null,
        ...(filter.studentId ? { answers: parsedAnswers(r.answers) } : {}),
      })),
      exam: {
        id: exam.id,
        title: exam.title,
        totalScore: exam.totalScore,
        status: exam.status,
        questions: exam.questions.map((q) => ({
          id: q.id,
          orderIndex: q.orderIndex,
          points: q.points,
          type: q.questionBank?.type ?? "ESSAY",
          text: q.questionBank?.text ?? "(missing question)",
          textAr: q.questionBank?.textAr ?? null,
          options: q.questionBank?.options ? (JSON.parse(q.questionBank.options) as string[]) : [],
          correctAnswer: q.questionBank?.correctAnswer ?? null,
          autoGradable: ["MCQ", "TRUE_FALSE", "SHORT_ANSWER"].includes(q.questionBank?.type ?? ""),
        })),
      },
    })
  })
}

/** POST /api/v1/exams/[id]/results — manual per-question grading for one attempt. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:grade")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({
      where: { id },
      include: { questions: { include: { questionBank: true } } },
    })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)

    const body = gradeSchema.parse(await req.json())

    const result = await db.examResult.findFirst({
      where: {
        examId: id,
        studentId: body.studentId,
        ...(body.attemptNo ? { attemptNo: body.attemptNo } : {}),
      },
      orderBy: { attemptNo: "desc" },
    })
    if (!result) return fail("NOT_FOUND", "Attempt not found", 404)

    // Manual scores apply to non-auto questions; auto questions come from the
    // stored objectiveScore. A scoreOverride bypasses per-question grading.
    const qById = new Map(exam.questions.map((q) => [q.id, q]))
    let manualScore = 0
    let manualMax = 0
    for (const [eqId, awarded] of Object.entries(body.scores)) {
      const q = qById.get(eqId)
      if (!q) return fail("VALIDATION_ERROR", `Unknown question ${eqId}`, 422)
      const auto = ["MCQ", "TRUE_FALSE", "SHORT_ANSWER"].includes(q.questionBank?.type ?? "")
      if (auto) return fail("VALIDATION_ERROR", "Objective questions are auto-graded", 422)
      if (awarded > q.points) return fail("VALIDATION_ERROR", `Score exceeds question maximum (${q.points})`, 422)
      manualScore += awarded
      manualMax += q.points
    }

    let finalScore: number
    if (body.scoreOverride !== undefined) {
      if (body.scoreOverride > exam.totalScore) {
        return fail("VALIDATION_ERROR", `Override exceeds exam total (${exam.totalScore})`, 422)
      }
      finalScore = body.scoreOverride
    } else {
      finalScore = (result.objectiveScore ?? 0) + manualScore
    }
    const pct = exam.totalScore > 0 ? (finalScore / exam.totalScore) * 100 : 0

    const updated = await db.examResult.update({
      where: { id: result.id },
      data: {
        score: finalScore,
        grade: letterFromPct(pct),
        status: "GRADED",
        gradedAt: new Date(),
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "ExamResult",
      entityId: result.id,
      meta: { examId: id, studentId: body.studentId, manualScore, finalScore },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, score: updated.score, grade: updated.grade })
  })
}
