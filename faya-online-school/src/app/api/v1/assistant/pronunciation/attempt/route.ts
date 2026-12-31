// FUT-07 batch 2: one pronunciation attempt — the student reads a practice
// line aloud, the server transcribes and scores it.
//
// POST /api/v1/assistant/pronunciation/attempt
//   STUDENT only, same rules as the voice study chat: grades:read, a
//   per-user rate limit (15/min, separate bucket), the provider chain of
//   src/lib/speech.ts. THE AUDIO IS NEVER STORED — it is transcribed in
//   memory, the audit row logs shape only (line id, transcript length,
//   score, band — never the words), and the response carries the transcript
//   plus the word-by-word comparison so the student sees exactly what was
//   heard and what to work on. The scoring itself is the deterministic,
//   Arabic-aware comparison of src/lib/pronunciation.ts.
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { resolveTranscriber } from "@/lib/speech"
import { assistantGate } from "@/lib/study-chat-server"
import { findPracticeLine, scorePronunciation } from "@/lib/pronunciation"
import { z } from "zod"

const attemptSchema = z.object({
  lineId: z.string().min(1).max(40),
  audio: z.string().min(100).max(10_000_000),
  mimeType: z.string().max(60).default("audio/webm"),
})

/** POST /api/v1/assistant/pronunciation/attempt */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "The pronunciation coach is available to students", 403)
    }

    const limiter = rateLimit(`pronunciation:${g.session.sub}`, 15, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many attempts — please wait a minute and try again", 429, {
        retryAfterSec: limiter.retryAfterSec,
      })
    }

    const parsed = attemptSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const line = findPracticeLine(body.lineId)
    if (!line) {
      return fail("VALIDATION_ERROR", "Unknown practice line", 422)
    }

    // L3.1: the ONE gate BEFORE the recording goes anywhere — the same
    // switch, consent and daily limit as the chat (L3.2: attempts count).
    const gate = await assistantGate(g.session.sub)
    if (!gate.allowed) {
      // L3.8: distinct codes so the card can name the exact reason.
      return fail(gate.failure.code, gate.failure.message, gate.failure.http)
    }

    const transcriber = await resolveTranscriber()
    if (!transcriber) {
      return fail("VOICE_UNAVAILABLE", "Voice practice is not configured on this server", 501)
    }

    let transcript: string
    try {
      // K6.7: the coach always tells the service the language is Arabic.
      transcript = await transcriber.transcribe(body.audio, body.mimeType, "ar")
    } catch (e) {
      console.error("[assistant] pronunciation transcribe failed:", (e as Error).message)
      return fail("VOICE_TRANSCRIBE_ERROR", "The recording could not be transcribed — please try again", 502)
    }
    if (!transcript || transcript.trim().length === 0) {
      return fail("VOICE_NO_SPEECH", "No speech was heard in the recording", 422)
    }

    const score = scorePronunciation(line.text, transcript)

    // L3.2: the attempt consumes the daily allowance — the audit row keys
    // the STUDENT id (entityId), the line id travels in the meta only.
    await logAudit({
      userId: g.session.sub,
      action: "PRONUNCIATION_ATTEMPT",
      entity: "PronunciationAttempt",
      entityId: gate.student.id,
      meta: { lineId: line.id, transcriptChars: transcript.length, score: score.score, band: score.band, transcriber: transcriber.name },
      ip: getClientIp(req),
    })

    return ok({
      lineId: line.id,
      transcript,
      score: score.score,
      band: score.band,
      words: score.words,
      extras: score.extras,
    })
  })
}
