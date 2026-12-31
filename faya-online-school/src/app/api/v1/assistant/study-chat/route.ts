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
// sandbox SDK when installed, else 501 ASSISTANT_UNAVAILABLE. The shared
// pipeline lives in src/lib/study-chat-server.ts (the voice route reuses it).
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { answerStudentChat, dangerStopAnswer } from "@/lib/study-chat-server"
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

    const outcome = await answerStudentChat(g.session.sub, body.messages, body.lang)
    if (!outcome.ok) {
      if (outcome.error === "NO_PROFILE") return fail("FORBIDDEN", "No student profile linked", 403)
      if (outcome.error === "DANGER_STOP") {
        // K6.1: the fixed, kind answer — the student's text never left the
        // server and nothing was stored beyond the audit shape.
        return ok({ dangerStop: true, reply: dangerStopAnswer(body.lang), provider: "safety-stop" })
      }
      if (outcome.error === "AI_OFF") return fail("ASSISTANT_UNAVAILABLE", "The AI helper is switched off by the school", 503)
      if (outcome.error === "DAILY_LIMIT") return fail("RATE_LIMITED", "The daily AI helper limit is reached — come back tomorrow", 429)
      if (outcome.error === "NO_AI_CONSENT") return fail("FORBIDDEN", "The AI helper needs the family's consent for this child", 403)
      if (outcome.error === "NO_PROVIDER") return fail("ASSISTANT_UNAVAILABLE", "The AI assistant is not configured on this server", 501)
      if (outcome.error === "TIMEOUT") return fail("ASSISTANT_TIMEOUT", "The assistant took too long — please try again", 504)
      return fail("ASSISTANT_PROVIDER_ERROR", "The assistant is not answering right now — please try again later", 502)
    }

    await logAudit({
      userId: g.session.sub,
      action: "ASSISTANT_CHAT",
      entity: "AssistantChat",
      entityId: outcome.entityId,
      meta: { provider: outcome.provider, turns: body.messages.length, lang: body.lang },
      ip: getClientIp(req),
    })

    return ok({ reply: outcome.reply, provider: outcome.provider })
  })
}
