// FUT-05 batch 1: practice quiz grading (server-side).
//
// POST /api/v1/assistant/practice-quiz/submit
//   STUDENT only. Body: { quizToken, answers: Record<questionId, optionIndex> }.
//   quizToken comes with the quiz and names its questions and its student.
//   Answers to anything outside that quiz are refused. The rest is graded only
//   while the question is still cleared for practice and used in no exam.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { gradePracticeQuiz, recordPracticeAttempts } from "@/lib/practice-quiz"
import { verifyPracticeQuiz } from "@/lib/practice-quiz-token"
import { z } from "zod"

const submitSchema = z.object({
  quizToken: z.string().min(1).max(8000),
  answers: z.record(z.string(), z.string().max(200)).refine((a) => Object.keys(a).length > 0 && Object.keys(a).length <= 50, {
    message: "answers must contain 1-50 questions",
  }),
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
    const allowed = new Set(given)
    if (Object.keys(body.answers).some((id) => !allowed.has(id))) {
      return fail("FORBIDDEN", "Answers include a question that is not in this quiz", 403)
    }

    const graded = await gradePracticeQuiz(self.id, body.answers)

    // FUT-05 batch 2: remember the outcome per question so the next quiz can
    // send the missed ones back to the front (spaced repetition).
    const stored = await recordPracticeAttempts(
      self.id,
      graded.perQuestion.map((r) => ({ questionId: r.questionId, correct: r.correct }))
    )

    return ok({ gradedAt: new Date().toISOString(), ...graded, stored })
  })
}
