// FUT-05 batch 1 + C6: practice quiz grading (server-side).
//
// POST /api/v1/assistant/practice-quiz/submit
//   STUDENT only. Body: { quizToken, answers, handInAgain? }.
//   quizToken comes with the quiz and names its questions, its student and
//   (C6) its quiz id, which is saved with the attempts; (quizId, questionId)
//   is unique. The first submission grades and stores. Handing the quiz in
//   AGAIN — with the answers it just showed — marks it learned; anything
//   else a second time answers 409. Two submissions at the same moment take
//   turns: one 200, one 409.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { gradePracticeQuiz } from "@/lib/practice-quiz"
import { verifyPracticeQuiz } from "@/lib/practice-quiz-token"
import { z } from "zod"

const submitSchema = z.object({
  quizToken: z.string().min(1).max(8000),
  answers: z.record(z.string(), z.string().max(200)).refine((a) => Object.keys(a).length > 0 && Object.keys(a).length <= 50, {
    message: "answers must contain 1-50 questions",
  }),
  handInAgain: z.boolean().optional(),
})

/** POST /api/v1/assistant/practice-quiz/submit */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "Practice quizzes are available to students", 403)
    }

    const parsed = submitSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const self = await db.student.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
    if (!self) return fail("FORBIDDEN", "No student profile linked", 403)

    const given = await verifyPracticeQuiz(body.quizToken, self.id)
    if (!given) return fail("QUIZ_EXPIRED", "This quiz is no longer open. Start a new one.", 403)
    const { questionIds, quizId } = given
    const allowed = new Set(questionIds)
    if (Object.keys(body.answers).some((id) => !allowed.has(id))) {
      return fail("FORBIDDEN", "Answers include a question that is not in this quiz", 403)
    }

    const graded = await gradePracticeQuiz(self.id, body.answers)

    // One Serializable transaction around the read of the stored attempts and
    // the write, so two submissions at the same moment take turns: the loser
    // sees the winner's rows (or hits the unique index) and answers 409.
    type SubmitOutcome =
      | { kind: "stored"; stored: number }
      | { kind: "learned" }
      | { kind: "conflict"; reason: "already-submitted" | "already-learned" | "different-answers" | "race" }
    const runTx = async () =>
      db.$transaction(
        async (tx): Promise<SubmitOutcome> => {
          const existing = await tx.practiceQuizAttempt.findMany({
            where: { studentId: self.id, quizId },
            select: { questionId: true, answer: true, learned: true },
          })

          if (existing.length === 0) {
            // First submission: one row per graded question.
            const stored = await tx.practiceQuizAttempt.createMany({
              data: graded.perQuestion.map((r) => ({
                studentId: self.id,
                quizId,
                questionId: r.questionId,
                correct: r.correct,
                answer: body.answers[r.questionId] ?? null,
              })),
            })
            return { kind: "stored", stored: stored.count }
          }

          if (existing.some((e) => e.learned)) {
            return { kind: "conflict", reason: "already-learned" }
          }
          if (!body.handInAgain) {
            return { kind: "conflict", reason: "already-submitted" }
          }
          // Handing in AGAIN is only valid with the answers it just showed.
          const sameAnswers = existing.every((e) => body.answers[e.questionId] !== undefined && body.answers[e.questionId] === e.answer)
          if (!sameAnswers) {
            return { kind: "conflict", reason: "different-answers" }
          }
          // Counts as learned: every row of this quiz is marked.
          await tx.practiceQuizAttempt.updateMany({
            where: { studentId: self.id, quizId },
            data: { learned: true, submittedAt: new Date() },
          })
          return { kind: "learned" }
        },
        { isolationLevel: "Serializable", timeout: 30_000, maxWait: 10_000 }
      )

    let outcome: SubmitOutcome
    try {
      outcome = await runTx()
    } catch (err) {
      const code = (err as { code?: string } | null)?.code
      if (code === "P2002" || code === "P2034") {
        // A concurrent submission of the same quiz won the race.
        return fail("QUIZ_ALREADY_SUBMITTED", "This quiz was handed in already. Start a new quiz.", 409)
      }
      throw err
    }

    if (outcome.kind === "conflict") {
      const message =
        outcome.reason === "already-learned"
          ? "This quiz was already handed in again — it counts as learned. Start a new quiz."
          : outcome.reason === "different-answers"
            ? "This quiz was already submitted with different answers."
            : outcome.reason === "race"
              ? "This quiz was handed in at the same moment somewhere else. Start a new quiz."
              : "This quiz was already submitted. Start a new quiz."
      return fail("QUIZ_ALREADY_SUBMITTED", message, 409)
    }

    if (outcome.kind === "learned") {
      return ok({ gradedAt: new Date().toISOString(), ...graded, learned: true, stored: 0 })
    }

    return ok({ gradedAt: new Date().toISOString(), ...graded, learned: false, stored: outcome.stored })
  })
}
