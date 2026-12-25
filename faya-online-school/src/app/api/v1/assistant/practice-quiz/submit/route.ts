// FUT-05 batch 1 + D2: practice quiz grading (server-side).
//
// POST /api/v1/assistant/practice-quiz/submit
//   STUDENT only. Body: { quizToken, answers } — exactly what the screen
//   sends. quizToken comes with the quiz and names its questions, its student
//   and its quiz id, which is saved with the attempts; (quizId, questionId)
//   is unique. A quiz can be handed in ONCE: the first submission grades and
//   stores; every second hand-in — the same answers or different ones —
//   answers 409 QUIZ_ALREADY_SUBMITTED and changes nothing. The whole
//   read-and-write runs inside nextReference, so on PostgreSQL many students
//   handing in at the same moment all get saved (a serialization conflict
//   reruns the transaction instead of answering 409), and a second hand-in
//   still reads the winner's rows and answers 409.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { gradePracticeQuiz } from "@/lib/practice-quiz"
import { verifyPracticeQuiz } from "@/lib/practice-quiz-token"
import { nextReference } from "@/lib/seq"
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
    const { questionIds, quizId } = given
    const allowed = new Set(questionIds)
    if (Object.keys(body.answers).some((id) => !allowed.has(id))) {
      return fail("FORBIDDEN", "Answers include a question that is not in this quiz", 403)
    }

    const graded = await gradePracticeQuiz(self.id, body.answers)

    // One Serializable transaction around the read of the stored attempts and
    // the write. nextReference reruns it on a serialization conflict (P2034)
    // or a unique violation (P2002) — safe, because every check re-reads the
    // current data. A second hand-in of the same quiz sees the winner's rows
    // and answers 409; different students never share rows, so their reruns
    // simply store.
    const outcome = await nextReference(
      () =>
        db.$transaction(
          async (tx): Promise<{ kind: "stored"; stored: number } | { kind: "already-submitted" }> => {
            const existing = await tx.practiceQuizAttempt.findMany({
              where: { studentId: self.id, quizId },
              select: { questionId: true },
            })
            if (existing.length > 0) return { kind: "already-submitted" }
            const stored = await tx.practiceQuizAttempt.createMany({
              data: graded.perQuestion.map((r) => ({
                studentId: self.id,
                quizId,
                questionId: r.questionId,
                correct: r.correct,
              })),
            })
            return { kind: "stored", stored: stored.count }
          },
          { isolationLevel: "Serializable", timeout: 30_000, maxWait: 10_000 }
        )
    )

    if (outcome.kind === "already-submitted") {
      return fail(
        "QUIZ_ALREADY_SUBMITTED",
        "This quiz was already handed in — a quiz can be handed in once. Start a new quiz.",
        409
      )
    }

    return ok({ gradedAt: new Date().toISOString(), ...graded, stored: outcome.stored })
  })
}
