// FUT-07 batch 1: voice for the study assistant — one round trip that turns
// the student's spoken question into the tutor's (optionally spoken) answer.
//
// POST /api/v1/assistant/study-chat/voice
//   STUDENT only, same rules as the text chat: grades:read, a per-user rate
//   limit (15/min, separate bucket), the guardrailed context prompt and the
//   provider chain of src/lib/llm.ts. The AUDIO ITSELF IS NEVER STORED — it
//   is transcribed in memory, the audit row logs shape only (providers,
//   language, transcript length, whether audio came back), and the response
//   carries the transcript so the student sees what the tutor heard.
//
// Body: { audio: base64, mimeType?, lang, wantAudio? } — mimeType is
// forwarded to the gateway provider (the sandbox SDK takes raw bytes).
// Speech providers resolve at runtime (src/lib/speech.ts): the school's
// audio gateway when VOICE_TRANSCRIBE_URL / VOICE_SPEECH_URL are set, else
// the sandbox SDK when installed, else 501 VOICE_UNAVAILABLE.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { assistantGate, answerStudentChat, dangerStopAnswer } from "@/lib/study-chat-server"
import { resolveTranscriber, resolveSpeaker, speakReply } from "@/lib/speech"
import { z } from "zod"

const voiceSchema = z.object({
  audio: z.string().min(100).max(10_000_000),
  mimeType: z.string().max(60).default("audio/webm"),
  lang: z.enum(["en", "ar"]).default("en"),
  wantAudio: z.boolean().default(false),
  // K6.8: the last turns of the conversation, as the text chat sends them.
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(18).default([]),
})

/** POST /api/v1/assistant/study-chat/voice */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "The study assistant is available to students", 403)
    }

    const limiter = rateLimit(`study-chat-voice:${g.session.sub}`, 15, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many questions — please wait a minute and try again", 429, {
        retryAfterSec: limiter.retryAfterSec,
      })
    }

    const parsed = voiceSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    // L3.1: the ONE gate BEFORE anything is sent — the recording must not
    // reach the speech company while the school switch, the child's consent
    // or the daily limit says no.
    const gate = await assistantGate(g.session.sub)
    if (!gate.allowed) {
      // L3.8: distinct codes so the card can name the exact reason.
      return fail(gate.failure.code, gate.failure.message, gate.failure.http)
    }

    const transcriber = await resolveTranscriber()
    if (!transcriber) {
      return fail("VOICE_UNAVAILABLE", "Voice questions are not configured on this server", 501)
    }

    // K6.5: a recording cap — 10 MB of base64 ≈ far more than 5 minutes of
    // speech; refuse the obvious outliers before any provider call.
    const bytes = Buffer.from(body.audio, "base64").length
    if (bytes > 6_000_000) {
      return fail("VALIDATION_ERROR", "The recording is too long — keep it under five minutes", 422)
    }

    let transcript: string
    try {
      // L3.6: the recorded mime type travels with the audio — iPhones send
      // mp4, most browsers send webm; the service no longer guesses.
      transcript = await transcriber.transcribe(body.audio, body.mimeType, body.lang)
    } catch (e) {
      console.error("[assistant] voice transcribe failed:", (e as Error).message)
      return fail("VOICE_TRANSCRIBE_ERROR", "The recording could not be transcribed — please try again", 502)
    }
    if (!transcript || transcript.trim().length === 0) {
      return fail("VOICE_NO_SPEECH", "No speech was heard in the recording", 422)
    }

    // K6.8: the voice question continues the conversation — the last turns
    // travel with it, exactly like the text chat.
    // L3.3: the transcribed question and the cleaned history go through the
    // same pipeline — the strip of older dangerous turns happens there.
    const outcome = await answerStudentChat(gate.student, g.session.sub, [...body.history, { role: "user", content: transcript.slice(0, 1000) }], body.lang)
    if (!outcome.ok) {
      if (outcome.error === "DANGER_STOP") {
        // K6.1: the fixed, kind answer as TEXT — the transcribed audio never
        // left the server, nothing stored, nobody notified.
        return ok({ transcript, dangerStop: true, reply: dangerStopAnswer(body.lang), provider: "safety-stop", audio: undefined })
      }
      if (outcome.error === "NO_PROVIDER") return fail("ASSISTANT_UNAVAILABLE", "The AI assistant is not configured on this server", 501)
      if (outcome.error === "TIMEOUT") return fail("ASSISTANT_TIMEOUT", "The assistant took too long — please try again", 504)
      return fail("ASSISTANT_PROVIDER_ERROR", "The assistant is not answering right now — please try again later", 502)
    }

    // Spoken replies are best-effort: without a speaker (or when it fails)
    // the text answer still stands.
    let audio: { data: string; mimeType: string } | undefined
    if (body.wantAudio) {
      const speaker = await resolveSpeaker()
      if (speaker) {
        try {
          audio = { data: await speakReply(speaker, outcome.reply), mimeType: "audio/wav" }
        } catch (e) {
          console.error("[assistant] voice speak failed:", (e as Error).message)
        }
      }
    }

    await logAudit({
      userId: g.session.sub,
      action: "ASSISTANT_CHAT_VOICE",
      entity: "AssistantChat",
      entityId: outcome.entityId,
      meta: { llm: outcome.provider, transcriber: transcriber.name, lang: body.lang, transcriptChars: transcript.length, hasAudio: audio !== undefined },
      ip: getClientIp(req),
    })

    return ok({ transcript, reply: outcome.reply, provider: outcome.provider, audio })
  })
}
