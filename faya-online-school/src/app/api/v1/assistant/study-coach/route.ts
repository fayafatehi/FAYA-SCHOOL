// FUT-04 batch 1: rule-based study coach, role-scoped.
//
// GET /api/v1/assistant/study-coach
//   STUDENT                  → their own coach card
//   PARENT (no STUDENT role) → one card per linked child
//   everyone else            → 403 (coaching is student/parent-facing)
//
// Permission gate: grades:read (STUDENT and PARENT hold it). The guidance is
// produced by the deterministic rule engine in src/lib/study-coach.ts over
// the student's FUT-06 signals, weakest graded subjects and upcoming
// homework — no model call, no invented content.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import type { EarlyWarningStudentRef } from "@/lib/early-warning-server"
import { buildStudyCoachCards } from "@/lib/study-coach"
import { getParentChildren } from "@/lib/portal"
import { assistantState } from "@/lib/study-chat-server"
import { resolveLlmProvider } from "@/lib/llm"
import { resolveTranscriber } from "@/lib/speech"

const STUDENT_SELECT = { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } } as const

/** GET /api/v1/assistant/study-coach */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const userId = g.session.sub
    let students: EarlyWarningStudentRef[] = []

    if (roles.includes("STUDENT")) {
      const self = await db.student.findUnique({ where: { userId }, select: STUDENT_SELECT })
      students = self ? [self] : []
    } else if (roles.includes("PARENT")) {
      const children = await getParentChildren(userId)
      const ids = children.map((c) => c.studentId)
      students = ids.length
        ? await db.student.findMany({ where: { id: { in: ids } }, select: STUDENT_SELECT, orderBy: { studentNo: "asc" } })
        : []
    } else {
      return fail("FORBIDDEN", "The study coach is available to students and parents", 403)
    }

    const cards = await buildStudyCoachCards(students)
    // FUT-04 batch 3 — the conversational half of the assistant is available
    // only when a provider is configured; FUT-07 adds the voice flag. The UI
    // reads both.
    const chatEnabled = (await resolveLlmProvider()) !== null
    const voiceEnabled = (await resolveTranscriber()) !== null
    // L3.8: the student's page says at once why the helper is closed. Parents
    // have no chat, so they get no state.
    const assistant = roles.includes("STUDENT") ? await assistantState(userId) : null
    return ok({ role: roles.includes("STUDENT") ? "STUDENT" : "PARENT", generatedAt: new Date().toISOString(), chatEnabled, voiceEnabled, assistant, students: cards })
  })
}
