// FUT-07 batch 2: the pronunciation coach's practice lines.
//
// GET /api/v1/assistant/pronunciation/lines
//   STUDENT only (like the study chat and the practice quiz). Returns the
//   curated static bank grouped by difficulty, with the difficulty the
//   student's grade level points at. Nothing is stored, nothing is provider
//   dependent — the card can always render.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { assistantState } from "@/lib/study-chat-server"
import { PRACTICE_LINES, recommendedDifficulty, type PracticeDifficulty } from "@/lib/pronunciation"

/** GET /api/v1/assistant/pronunciation/lines */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "The pronunciation coach is available to students", 403)
    }

    const self = await db.student.findUnique({
      where: { userId: g.session.sub },
      select: { currentClass: { select: { gradeLevel: { select: { level: true } } } } },
    })
    const recommended = recommendedDifficulty(self?.currentClass?.gradeLevel?.level ?? null)

    const difficulties: PracticeDifficulty[] = ["LETTERS", "WORDS", "SENTENCES"]
    return ok({
      recommended,
      // L3.8: the lines stay readable; only the microphone is closed.
      assistant: await assistantState(g.session.sub),
      groups: difficulties.map((difficulty) => ({
        difficulty,
        lines: PRACTICE_LINES.filter((l) => l.difficulty === difficulty),
      })),
    })
  })
}
