// Attempt submission: auto-grades objective questions (MCQ, TRUE_FALSE,
// SHORT_ANSWER) and routes exams containing essays to the manual grading
// queue. The request carries the student's answers, so nothing typed since the
// last save is lost. A late submission (past deadline + grace) is still
// accepted, with the answers saved in time.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentIdForSession } from "@/lib/exams"
import { GRACE_MS, answersSchema, attemptDeadline, loadMeta, mergeAnswers } from "@/lib/exam-attempt"
import { autoGrade, letterFromPct, round1, type GradableQuestion } from "@/lib/grading"

const submitSchema = z.object({ answers: answersSchema.default({}) })

/** POST /api/v1/exams/[id]/attempt/submit — finalize and auto-grade the attempt. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) return fail("FORBIDDEN", "Only students take exams online", 403)
    const studentId = await studentIdForSession(g.session.sub)
    if (!studentId) return fail("FORBIDDEN", "No student profile linked", 403)
    const { id } = await ctx.params
    const raw = await req.text()
    const body = submitSchema.parse(raw ? JSON.parse(raw) : {})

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

    const deadline = attemptDeadline(attempt.startedAt, exam)
    const submittedAt = new Date()
    const inTime = submittedAt.getTime() <= deadline.getTime() + GRACE_MS

    const meta = loadMeta(attempt.answers)
    if (inTime) mergeAnswers(meta, body.answers, exam.questions.map((q) => q.id))
    const gradable: GradableQuestion[] = exam.questions
      .filter((q) => q.questionBank)
      .map((q) => ({
        id: q.id,
        type: q.questionBank!.type,
        options: q.questionBank!.options,
        correctAnswer: q.questionBank!.correctAnswer,
        points: q.points,
      }))
    const result = autoGrade(gradable, meta.answers)

    const fullyAuto = result.manualMax === 0
    const score = fullyAuto ? result.objectiveScore : null
    const pct = fullyAuto && exam.totalScore > 0 ? (result.objectiveScore / exam.totalScore) * 100 : null

    const status = fullyAuto ? "GRADED" : "SUBMITTED"
    const grade = pct !== null ? letterFromPct(pct) : null
    const updated = await db.examResult.updateMany({
      where: { id: attempt.id, status: "IN_PROGRESS" },
      data: {
        status,
        answers: JSON.stringify(meta),
        objectiveScore: result.objectiveScore,
        score,
        grade,
        submittedAt: inTime ? submittedAt : deadline,
        gradedAt: fullyAuto ? submittedAt : null,
      },
    })
    if (updated.count === 0) return fail("NOT_FOUND", "No active attempt", 404)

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
      late: !inTime,
      status,
      objectiveScore: result.objectiveScore,
      objectiveMax: result.objectiveMax,
      manualMax: result.manualMax,
      score,
      grade,
      // Objective breakdown lets the student review wrong answers once the
      // exam is published by the teacher.
    })
  })
}
