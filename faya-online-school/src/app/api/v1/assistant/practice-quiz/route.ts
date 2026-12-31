// FUT-05 batch 1: adaptive practice quiz generation.
//
// GET /api/v1/assistant/practice-quiz
//   STUDENT only → a sanitized MCQ set of questions cleared for practice,
//   preferring the student's weakest graded subjects. 403 for everyone else (practice is
//   self-facing; parents get the study coach card instead).
//
// The response never contains correct answers — grading happens server-side
// on POST /api/v1/assistant/practice-quiz/submit, which needs the quizToken
// returned here.
import { randomUUID } from "crypto"

import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { buildPracticeQuiz } from "@/lib/practice-quiz"
import { signPracticeQuiz } from "@/lib/practice-quiz-token"

/** GET /api/v1/assistant/practice-quiz */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "Practice quizzes are available to students", 403)
    }

    const self = await db.student.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
    if (!self) {
      return ok({ generatedAt: new Date().toISOString(), quizToken: null, questions: [], weakSubjectNames: [], weakSubjectNamesAr: [], poolSize: 0, reviewCount: 0, difficulty: null })
    }

    const quiz = await buildPracticeQuiz(self.id)
    // C6: the quiz id travels inside the signed token and is saved with the
    // attempts, so the quiz can be handed in again exactly once.
    const quizId = randomUUID()
    const quizToken = quiz.questions.length ? await signPracticeQuiz(self.id, quiz.questions.map((q) => q.id), quizId) : null
    return ok({ generatedAt: new Date().toISOString(), quizToken, quizId, ...quiz })
  })
}
