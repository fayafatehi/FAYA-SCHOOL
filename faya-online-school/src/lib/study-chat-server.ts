// FUT-04 batch 3 + FUT-07 batch 1: the chat pipeline both the text and the
// voice study-assistant endpoints share — student profile, guardrailed
// context prompt, provider call with timeout. Routes own the guards, rate
// limits, zod parsing and audit rows; nothing here stores conversation
// content.
import { db } from "@/lib/prisma"
import { logAudit } from "@/lib/audit"
import { hasDangerSign, dangerSignOf } from "@/lib/student-safety"
import { aiHelperSettings } from "@/lib/ai-settings"
import { dailyLimitsReached } from "@/lib/ai-limits"
import { effectiveChildConsent } from "@/lib/consents"
import { buildStudyCoachCards } from "@/lib/study-coach"
import { buildStudyChatSystemPrompt, resolveLlmProvider, trimChatHistory, withLlmTimeout, type LlmChatMessage } from "@/lib/llm"

export type ChatOutcome =
  | { ok: true; reply: string; provider: string; entityId: string }
  | { ok: false; error: "NO_PROFILE" | "NO_PROVIDER" | "TIMEOUT" | "PROVIDER" | "AI_OFF" | "NO_AI_CONSENT" | "DAILY_LIMIT" | "DANGER_STOP" }

/** The fixed, kind safety answer (wording "to be approved" by a child
 *  welfare professional before production). Returns it, nothing stored. */
export function dangerStopAnswer(lang: "en" | "ar"): string {
  return lang === "ar"
    ? "شكرًا لثقتك. ما كتبتَه يبدو مهمًا وخطيرًا، ولا يُمكن لأي ذكاء اصطناعي أن يسمعك بمفرده. من فضلك تحدث الآن مع شخص كبير تثق به — معلم تثق به أو ولي أمر — وإذا كنت في خطر فاتصل بخدمات الطوارئ المحلية فورًا. يمكنك أيضًا كتابة ما يجري في نموذج الإبلاغ عن المخاوف في صفحة السلامة، وسيصل إلى مسؤول رعاية الطلاب مباشرة."
    : "Thank you for trusting me with this. What you wrote sounds serious and dangerous, and no AI can be the one to hear it. Please talk right now to an adult you trust — a teacher you trust or your guardian — and if you are in danger call your local emergency services immediately. You can also write what is happening in the Report a Concern form on the Safety page; it goes straight to the student welfare officer."
}

/** K6.1: the danger stop — runs BEFORE anything leaves the server. Pure
 *  detection on the student's own text; nothing stored, nobody notified. */
export function dangerStop(messages: LlmChatMessage[]): boolean {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  return lastUser ? hasDangerSign(lastUser.content) : false
}

/** K6.3: both gates must pass before a request leaves the server — the
 *  school's written agreement (switch on) and the child's own AI consent. */
export async function aiHelperAllowed(studentId: string): Promise<{ allowed: boolean; reason: "SCHOOL_OFF" | "NO_AI_CONSENT" | "DAILY_LIMIT" | null }> {
  const settings = await aiHelperSettings(db)
  if (!settings.enabled) return { allowed: false, reason: "SCHOOL_OFF" }
  const state = await effectiveChildConsent(studentId, "AI_HELPER")
  if (state.value !== "YES") return { allowed: false, reason: "NO_AI_CONSENT" }
  // K6.5: the durable daily limits (per student, per school) on top of the
  // per-minute rate limits the routes carry. The function's parameter is the
  // session user's id; resolveStudentProfile keys on it.
  const self = await resolveStudentProfile(studentId)
  if (self) {
    const { reached } = await dailyLimitsReached(self.id)
    if (reached) return { allowed: false, reason: "DAILY_LIMIT" }
  }
  return { allowed: true, reason: null }
}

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

  // K6.3: the school switch and the child's AI consent — without both, no
  // request leaves the server.
  const gates = await aiHelperAllowed(self.id)
  if (!gates.allowed) return { ok: false, error: gates.reason === "SCHOOL_OFF" ? "AI_OFF" : "NO_AI_CONSENT" }

  // K6.1: the danger stop runs BEFORE the provider is even resolved — a
  // match means the student's text never leaves the server and the fixed
  // kind answer goes back regardless of any provider state.
  if (dangerStop(messages)) {
    await logAudit({
      userId,
      action: "ASSISTANT_SAFETY_STOP",
      entity: "AssistantChat",
      entityId: self.id,
      meta: { sign: dangerSignOf(messages.filter((m) => m.role === "user").map((m) => m.content).join(" ")) ?? "unknown" },
    })
    return { ok: false, error: "DANGER_STOP" }
  }

  const provider = await resolveLlmProvider()
  if (!provider) return { ok: false, error: "NO_PROVIDER" }

  const cards = await buildStudyCoachCards([
    { id: self.id, studentNo: "", fullName: self.fullName, fullNameAr: self.fullNameAr, currentClass: self.currentClass },
  ])
  const card = cards[0]
  const ar = lang === "ar"
  // K6.2: the child's name never travels to the provider — the prompt
  // carries the class and the coach context only.
  const system = buildStudyChatSystemPrompt({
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
