// FUT-04 batch 3 + FUT-07 batch 1: the chat pipeline both the text and the
// voice study-assistant endpoints share — student profile, guardrailed
// context prompt, provider call with timeout. Routes own the guards, rate
// limits, zod parsing and audit rows; nothing here stores conversation
// content.
import { db } from "@/lib/prisma"
import { buildStudyCoachCards } from "@/lib/study-coach"
import { buildStudyChatSystemPrompt, resolveLlmProvider, trimChatHistory, withLlmTimeout, type LlmChatMessage } from "@/lib/llm"

export type ChatOutcome =
  | { ok: true; reply: string; provider: string; entityId: string }
  | { ok: false; error: "NO_PROFILE" | "NO_PROVIDER" | "TIMEOUT" | "PROVIDER" }

/** Resolves the signed-in student's own profile, or null. */
export async function resolveStudentProfile(userId: string) {
  return db.student.findUnique({
    where: { userId },
    select: { id: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
  })
}

/**
 * One tutor turn: builds the guardrailed system prompt from the student's
 * own coach context, trims the history, and calls the configured provider.
 */
export async function answerStudentChat(
  userId: string,
  messages: LlmChatMessage[],
  lang: "en" | "ar"
): Promise<ChatOutcome> {
  const self = await resolveStudentProfile(userId)
  if (!self) return { ok: false, error: "NO_PROFILE" }

  const provider = await resolveLlmProvider()
  if (!provider) return { ok: false, error: "NO_PROVIDER" }

  const cards = await buildStudyCoachCards([
    { id: self.id, studentNo: "", fullName: self.fullName, fullNameAr: self.fullNameAr, currentClass: self.currentClass },
  ])
  const card = cards[0]
  const ar = lang === "ar"
  const system = buildStudyChatSystemPrompt({
    studentName: ar && self.fullNameAr ? self.fullNameAr : self.fullName,
    className: self.currentClass ? (ar ? self.currentClass.nameAr : self.currentClass.name) : null,
    lang,
    weakestSubjects: (card?.weakestSubjects ?? []).map((s) => ({ name: ar ? s.nameAr || s.name : s.name, avgPct: s.avgPct })),
    nextDue: (card?.nextDue ?? []).map((d) => ({ title: ar && d.titleAr ? d.titleAr : d.title, dueDate: d.dueDate })),
  })

  const history = trimChatHistory(messages)
  if (history.length === 0) return { ok: false, error: "PROVIDER" }

  try {
    const reply = await withLlmTimeout(provider.complete([{ role: "system", content: system }, ...history]))
    return { ok: true, reply, provider: provider.name, entityId: self.id }
  } catch (e) {
    if ((e as Error).message === "LLM_TIMEOUT") return { ok: false, error: "TIMEOUT" }
    console.error("[assistant] study chat provider failed:", (e as Error).message)
    return { ok: false, error: "PROVIDER" }
  }
}
