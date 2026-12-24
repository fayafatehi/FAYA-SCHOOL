// FUT-05 batch 1: practice quiz grading (server-side).
//
// POST /api/v1/assistant/practice-quiz/submit
//   STUDENT only. Body: { answers: Record<questionId, optionIndex> }.
//   Re-fetches the submitted questions from the question bank and grades with
//   the pure gradePracticeAnswers(), returning per-question feedback with the
//   correct answer revealed after submission.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { gradePracticeAnswers } from "@/lib/practice-quiz"
import { z } from "zod"

const submitSchema = z.object({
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

    const questionIds = Object.keys(body.answers)
    const rows = await db.questionBank.findMany({
      where: { id: { in: questionIds }, type: "MCQ", options: { not: null }, correctAnswer: { not: null } },
      select: { id: true, correctAnswer: true, options: true, points: true },
    })
    const graded = gradePracticeAnswers(
      rows.map((r) => ({ id: r.id, correctAnswer: r.correctAnswer as string, options: JSON.parse(r.options as string) as string[], points: r.points })),
      body.answers
    )

    return ok({ gradedAt: new Date().toISOString(), ...graded })
  })
}
