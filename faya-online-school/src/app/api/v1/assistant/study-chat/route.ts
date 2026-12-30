// FUT-04 batch 3: LLM-backed conversational study assistant.
//
// POST /api/v1/assistant/study-chat
//   STUDENT only — the chat is the student's own tutor; parents keep the
//   read-only coach card (FUT-04 batch 1) and cannot chat for their child.
//   Body: { messages: [{ role: "user"|"assistant", content }], lang } — the
//   client owns the conversation; the server keeps nothing.
//
// Safety: fixed-window rate limit per user (15/min), a strict guardrailed
// system prompt built from the student's own coach context (FUT-06 signals,
// weakest subjects, upcoming homework — same source as the coach card),
// history trimmed server-side, 30 s provider timeout, and an audit row that
// records the call's shape (provider, turns, language) but never the chat
// content — study conversations are not stored anywhere.
//
// The provider resolves at request time (src/lib/llm.ts): the school's
// OpenAI-compatible gateway when LLM_API_URL/LLM_API_KEY are set, else the
// sandbox SDK when installed, else 501 ASSISTANT_UNAVAILABLE.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { db } from "@/lib/prisma"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { buildStudyCoachCards } from "@/lib/study-coach"
import { buildStudyChatSystemPrompt, resolveLlmProvider, trimChatHistory, withLlmTimeout, type LlmChatMessage } from "@/lib/llm"
import { z } from "zod"

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(1000) }))
    .min(1)
    .max(20)
    .refine((m) => m[m.length - 1]?.role === "user", { message: "the last message must come from the student" }),
  lang: z.enum(["en", "ar"]).default("en"),
})

/** POST /api/v1/assistant/study-chat */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "The study assistant is available to students", 403)
    }

    const limiter = rateLimit(`study-chat:${g.session.sub}`, 15, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many questions — please wait a minute and try again", 429, {
        retryAfterSec: limiter.retryAfterSec,
      })
    }

    const parsed = chatSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const self = await db.student.findUnique({
      where: { userId: g.session.sub },
      select: { id: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })
    if (!self) return fail("FORBIDDEN", "No student profile linked", 403)

    const provider = await resolveLlmProvider()
    if (!provider) {
      return fail("ASSISTANT_UNAVAILABLE", "The AI assistant is not configured on this server", 501)
    }

    // Same source as the coach card: one card for this student carries the
    // early-warning context the prompt needs.
    const cards = await buildStudyCoachCards([
      { id: self.id, studentNo: "", fullName: self.fullName, fullNameAr: self.fullNameAr, currentClass: self.currentClass },
    ])
    const card = cards[0]
    const ar = body.lang === "ar"
    const system = buildStudyChatSystemPrompt({
      studentName: ar && self.fullNameAr ? self.fullNameAr : self.fullName,
      className: self.currentClass ? (ar ? self.currentClass.nameAr : self.currentClass.name) : null,
      lang: body.lang,
      weakestSubjects: (card?.weakestSubjects ?? []).map((s) => ({ name: ar ? s.nameAr || s.name : s.name, avgPct: s.avgPct })),
      nextDue: (card?.nextDue ?? []).map((d) => ({ title: ar && d.titleAr ? d.titleAr : d.title, dueDate: d.dueDate })),
    })

    const history: LlmChatMessage[] = trimChatHistory(body.messages)
    if (history.length === 0) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422)
    }

    let reply: string
    try {
      reply = await withLlmTimeout(provider.complete([{ role: "system", content: system }, ...history]))
    } catch (e) {
      const message = (e as Error).message
      if (message === "LLM_TIMEOUT") {
        return fail("ASSISTANT_TIMEOUT", "The assistant took too long — please try again", 504)
      }
      console.error("[assistant] study chat provider failed:", message)
      return fail("ASSISTANT_PROVIDER_ERROR", "The assistant is not answering right now — please try again later", 502)
    }

    await logAudit({
      userId: g.session.sub,
      action: "ASSISTANT_CHAT",
      entity: "AssistantChat",
      entityId: self.id,
      meta: { provider: provider.name, turns: body.messages.length, lang: body.lang },
      ip: getClientIp(req),
    })

    return ok({ reply, provider: provider.name })
  })
}
