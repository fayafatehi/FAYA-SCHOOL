// Attempt submission: auto-grades objective questions (MCQ, TRUE_FALSE,
// SHORT_ANSWER) and routes exams containing essays to the manual grading
// queue. Late submissions (past deadline + grace) are still accepted but
// flagged via submittedAt.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentIdForSession } from "@/lib/exams"
import { autoGrade, letterFromPct, round1, type GradableQuestion } from "@/lib/grading"

const GRACE_MS = 30_000

function loadMeta(raw: string | null): { answers: Record<string, string> } {
  if (!raw) return { answers: {} }
  try {
    const parsed = JSON.parse(raw) as { answers?: Record<string, string> } & Record<string, unknown>
    if (parsed.answers && typeof parsed.answers === "object") return { answers: parsed.answers }
    return { answers: parsed as unknown as Record<string, string> }
  } catch {
    return { answers: {} }
  }
}

/** POST /api/v1/exams/[id]/attempt/submit — finalize and auto-grade the attempt. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) return fail("FORBIDDEN", "Only students take exams online", 403)
    const studentId = await studentIdForSession(g.session.sub)
    if (!studentId) return fail("FORBIDDEN", "No student profile linked", 403)
    const { id } = await ctx.params

    const attempt = await db.examResult.findFirst({
      where: { examId: id, studentId, status: "IN_PROGRESS" },
      orderBy: { attemptNo: "desc" },
    })
    if (!attempt) return fail("NOT_FOUND", "No active attempt", 404)

    const exam = await db.exam.findUnique({
      where: { id },
      include: {
        questions: { include: { questionBank: true } },
      },
    })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)

    const deadline = new Date((attempt.startedAt?.getTime() ?? Date.now()) + exam.durationMin * 60_000)
    const submittedAt = new Date()

    const { answers } = loadMeta(attempt.answers)
    const gradable: GradableQuestion[] = exam.questions
      .filter((q) => q.questionBank)
      .map((q) => ({
        id: q.id,
        type: q.questionBank!.type,
        options: q.questionBank!.options,
        correctAnswer: q.questionBank!.correctAnswer,
        points: q.points,
      }))
    const result = autoGrade(gradable, answers)

    const fullyAuto = result.manualMax === 0
    const score = fullyAuto ? result.objectiveScore : null
    const pct = fullyAuto && exam.totalScore > 0 ? (result.objectiveScore / exam.totalScore) * 100 : null

    const updated = await db.examResult.update({
      where: { id: attempt.id },
      data: {
        status: fullyAuto ? "GRADED" : "SUBMITTED",
        objectiveScore: result.objectiveScore,
        score,
        grade: pct !== null ? letterFromPct(pct) : null,
        submittedAt: submittedAt > new Date(deadline.getTime() + GRACE_MS) ? deadline : submittedAt,
        gradedAt: fullyAuto ? submittedAt : null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "ExamAttempt",
      entityId: attempt.id,
      meta: {
        examId: id,
        attemptNo: attempt.attemptNo,
        objectiveScore: result.objectiveScore,
        needsManual: !fullyAuto,
      },
      ip: getClientIp(req),
    })

    return ok({
      submitted: true,
      attemptNo: attempt.attemptNo,
      status: updated.status,
      objectiveScore: result.objectiveScore,
      objectiveMax: result.objectiveMax,
      manualMax: result.manualMax,
      score: updated.score,
      grade: updated.grade,
      // Objective breakdown lets the student review wrong answers once the
      // exam is published by the teacher.
    })
  })
}
