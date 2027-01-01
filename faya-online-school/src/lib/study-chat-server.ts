// FUT-04 batch 3 + FUT-07 batch 1: the chat pipeline both the text and the
// voice study-assistant endpoints share. Routes own the guards, rate limits,
// zod parsing and audit rows; nothing here stores conversation content.
//
// L3.1: ONE gate — assistantGate — decides whether anything may be sent at
// all (school switch, the child's AI_HELPER consent, the daily limit).
// Every assistant route (text chat, voice, pronunciation) calls it BEFORE
// anything leaves the server: no transcription, no provider call, no
// scoring.
import { db } from "@/lib/prisma"
import { logAudit } from "@/lib/audit"
import { hasDangerSign, dangerSignOf, stripDangerTurns } from "@/lib/student-safety"
import { aiHelperSettings } from "@/lib/ai-settings"
import { dailyLimitsReached } from "@/lib/ai-limits"
import { effectiveChildConsent } from "@/lib/consents"
import { buildStudyCoachCards } from "@/lib/study-coach"
import { buildStudyChatSystemPrompt, resolveLlmProvider, trimChatHistory, withLlmTimeout, type LlmChatMessage } from "@/lib/llm"

export type ChatOutcome =
  | { ok: true; reply: string; provider: string; entityId: string }
  | { ok: false; error: "NO_PROFILE" | "NO_PROVIDER" | "TIMEOUT" | "PROVIDER" | "DANGER_STOP" }

export interface GateFailure {
  code: "NO_PROFILE" | "AI_OFF" | "AI_CONSENT_REQUIRED" | "DAILY_LIMIT"
  http: 403 | 503 | 429
  message: string
}

/** The fixed, kind safety answer (wording "to be approved" by a child
 *  welfare professional before production). Returns it, nothing stored. */
export function dangerStopAnswer(lang: "en" | "ar"): string {
  return lang === "ar"
    ? "شكرًا لثقتك. ما كتبتَه يبدو مهمًا وخطيرًا، ولا يُمكن لأي ذكاء اصطناعي أن يسمعك بمفرده. من فضلك تحدث الآن مع شخص كبير تثق به — معلم تثق به أو ولي أمر — وإذا كنت في خطر فاتصل بخدمات الطوارئ المحلية فورًا. يمكنك أيضًا كتابة ما يجري في نموذج الإبلاغ عن المخاوف في صفحة السلامة، وسيصل إلى مسؤول رعاية الطلاب مباشرة."
    : "Thank you for trusting me with this. What you wrote sounds serious and dangerous, and no AI can be the one to hear it. Please talk right now to an adult you trust — a teacher you trust or your guardian — and if you are in danger call your local emergency services immediately. You can also write what is happening in the Report a Concern form on the Safety page; it goes straight to the student welfare officer."
}

/** L3.1: THE gate. Every assistant route calls this before anything is
 *  sent anywhere — the school's written agreement (switch on), the child's
 *  own AI_HELPER consent (K2), then the durable daily limits (L3.2: keyed
 *  on the STUDENT id, pronunciation attempts counted, the day measured in
 *  School.timezone). One function, so the three routes can never drift. */
export async function assistantGate(userId: string): Promise<
  | { allowed: true; student: { id: string; fullName: string; fullNameAr: string | null; currentClass: { id: string; name: string; nameAr: string } | null } }
  | { allowed: false; failure: GateFailure }
> {
  const self = await resolveStudentProfile(userId)
  if (!self) {
    return { allowed: false, failure: { code: "NO_PROFILE", http: 403, message: "No student profile linked" } }
  }
  const settings = await aiHelperSettings(db)
  if (!settings.enabled) {
    return { allowed: false, failure: { code: "AI_OFF", http: 503, message: "The AI helper is switched off by the school" } }
  }
  const state = await effectiveChildConsent(self.id, "AI_HELPER")
  if (state.value !== "YES") {
    return { allowed: false, failure: { code: "AI_CONSENT_REQUIRED", http: 403, message: "The AI helper needs the family's consent for this child" } }
  }
  const { reached } = await dailyLimitsReached(self.id)
  if (reached) {
    return { allowed: false, failure: { code: "DAILY_LIMIT", http: 429, message: "The daily AI helper limit is reached — come back tomorrow" } }
  }
  return { allowed: true, student: self }
}

/** L3.8: what the chat and the voice practice show when the page opens, from
 *  the same gate that decides later: "READY" or the reason it is closed. */
export async function assistantState(userId: string): Promise<"READY" | GateFailure["code"]> {
  const gate = await assistantGate(userId)
  return gate.allowed ? "READY" : gate.failure.code
}

/** Resolves the signed-in student's own profile, or null. */
export async function resolveStudentProfile(userId: string) {
  return db.student.findUnique({
    where: { userId },
    select: { id: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
  })
}

/**
 * One tutor turn, for a student the route has ALREADY passed through
 * assistantGate. L3.3: the history is cleaned before it travels — every
 * user turn that carried a danger sign, and the answers after it, are
 * removed; the CURRENT question is checked by itself, and when it carries
 * a sign the whole turn ends here with the fixed kind answer.
 */
export async function answerStudentChat(
  student: { id: string; fullName: string; fullNameAr: string | null; currentClass: { id: string; name: string; nameAr: string } | null },
  userId: string,
  messages: LlmChatMessage[],
  lang: "en" | "ar"
): Promise<ChatOutcome> {
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return { ok: false, error: "PROVIDER" }
  }
  const current = messages[messages.length - 1]

  // K6.1: the danger stop on the student's OWN words — nothing leaves the
  // server, the provider is never even resolved.
  if (hasDangerSign(current.content)) {
    await logAudit({
      userId,
      action: "ASSISTANT_SAFETY_STOP",
      entity: "AssistantChat",
      entityId: student.id,
      meta: { sign: dangerSignOf(current.content) ?? "unknown" },
    })
    return { ok: false, error: "DANGER_STOP" }
  }

  // L3.3: an older dangerous turn (stopped when it was asked) must not ride
  // to the provider inside the history — strip it and everything after it.
  const cleanHistory = stripDangerTurns(messages.slice(0, -1).filter((m): m is LlmChatMessage & { role: "user" | "assistant" } => m.role === "user" || m.role === "assistant"))
  const history = trimChatHistory([...cleanHistory, current])
  if (history.length === 0) return { ok: false, error: "PROVIDER" }

  const provider = await resolveLlmProvider()
  if (!provider) return { ok: false, error: "NO_PROVIDER" }

  const cards = await buildStudyCoachCards([
    { id: student.id, studentNo: "", fullName: student.fullName, fullNameAr: student.fullNameAr, currentClass: student.currentClass },
  ])
  const card = cards[0]
  const ar = lang === "ar"
  // K6.2: the child's name never travels to the provider — the prompt
  // carries the class and the coach context only.
  const system = buildStudyChatSystemPrompt({
    className: student.currentClass ? (ar ? student.currentClass.nameAr : student.currentClass.name) : null,
    lang,
    weakestSubjects: (card?.weakestSubjects ?? []).map((s) => ({ name: ar ? s.nameAr || s.name : s.name, avgPct: s.avgPct })),
    nextDue: (card?.nextDue ?? []).map((d) => ({ title: ar && d.titleAr ? d.titleAr : d.title, dueDate: d.dueDate })),
  })

  try {
    const reply = await withLlmTimeout(provider.complete([{ role: "system", content: system }, ...history]))
    return { ok: true, reply, provider: provider.name, entityId: student.id }
  } catch (e) {
    if ((e as Error).message === "LLM_TIMEOUT") return { ok: false, error: "TIMEOUT" }
    console.error("[assistant] study chat provider failed:", (e as Error).message)
    return { ok: false, error: "PROVIDER" }
  }
}
