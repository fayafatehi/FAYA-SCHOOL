// FUT-07 batch 1: voice for the study assistant — speech-to-text for the
// student's question and text-to-speech for the tutor's reply.
//
// Providers resolve at runtime, mirroring src/lib/llm.ts:
//   1. the school's audio gateway when VOICE_TRANSCRIBE_URL / VOICE_SPEECH_URL
//      are set (OpenAI-style: multipart file upload expecting {text} back for
//      transcription, JSON {input} expecting audio bytes back for speech —
//      both authenticated with LLM_API_KEY), so student audio goes only where
//      the school points it;
//   2. the z-ai sandbox SDK when it happens to be installed in this
//      development sandbox (hidden runtime import — the repo never depends on
//      it and a fresh `npm ci` builds fine);
//   3. nothing — the voice feature is off and the text chat keeps working.
//
// The TTS providers take at most 1000 characters per call, so longer replies
// are spoken from their first 1000 characters (the system prompt already
// keeps answers short). Pure parts are unit-tested; nothing is stored.
import { withLlmTimeout } from "@/lib/llm"

export interface Transcriber {
  name: string
  /** Raw audio bytes, base64-encoded. Resolves with the spoken words. */
  transcribe(base64: string): Promise<string>
}

export interface Speaker {
  name: string
  /** Resolves with WAV/MP3 audio bytes, base64-encoded. */
  speak(text: string): Promise<string>
}

const TTS_MAX_CHARS = 1000
const ASR_TIMEOUT_MS = 30_000
const TTS_TIMEOUT_MS = 60_000

/** The longest text a TTS call may carry (providers cap at 1024). */
export const speechInputCap = (text: string): string => (text.length > TTS_MAX_CHARS ? text.slice(0, TTS_MAX_CHARS) : text)

type ZaiAudio = {
  audio: {
    asr: { create(args: { file_base64: string }): Promise<{ text?: string }> }
    tts: { create(args: { input: string; voice: string; speed: number; response_format: string; stream: boolean }): Promise<Response> }
  }
}

const hiddenImport = new Function("m", "return import(m)") as (m: string) => Promise<unknown>

let zaiAudioPromise: Promise<ZaiAudio | null> | null = null
function getZaiAudio(): Promise<ZaiAudio | null> {
  if (!zaiAudioPromise) {
    zaiAudioPromise = (async () => {
      try {
        const mod = (await hiddenImport("z-ai-web-dev-sdk")) as { default?: { create(): Promise<ZaiAudio> } }
        const ZAI = mod.default
        if (!ZAI?.create) return null
        return await ZAI.create()
      } catch {
        return null
      }
    })()
  }
  return zaiAudioPromise
}

function isAsrGatewayConfigured(): boolean {
  return Boolean(process.env.VOICE_TRANSCRIBE_URL && process.env.LLM_API_KEY)
}

function isTtsGatewayConfigured(): boolean {
  return Boolean(process.env.VOICE_SPEECH_URL && process.env.LLM_API_KEY)
}

async function gatewayTranscribe(base64: string): Promise<string> {
  const bytes = Buffer.from(base64, "base64")
  const form = new FormData()
  form.append("file", new Blob([new Uint8Array(bytes)]), "speech.webm")
  form.append("model", process.env.VOICE_MODEL_ASR ?? "whisper-1")
  const res = await fetch(process.env.VOICE_TRANSCRIBE_URL as string, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.LLM_API_KEY}` },
    body: form,
    signal: AbortSignal.timeout(ASR_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`ASR gateway answered ${res.status}`)
  const json = (await res.json()) as { text?: string }
  const text = json.text?.trim()
  if (!text) throw new Error("ASR gateway returned no text")
  return text
}

async function gatewaySpeak(text: string): Promise<string> {
  const res = await fetch(process.env.VOICE_SPEECH_URL as string, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LLM_API_KEY}` },
    body: JSON.stringify({ model: process.env.VOICE_MODEL_TTS ?? "tts-1", voice: process.env.VOICE_TTS_VOICE ?? "alloy", input: text }),
    signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`TTS gateway answered ${res.status}`)
  const buffer = Buffer.from(new Uint8Array(await res.arrayBuffer()))
  if (buffer.length === 0) throw new Error("TTS gateway returned no audio")
  return buffer.toString("base64")
}

async function zaiTranscribe(base64: string): Promise<string> {
  const client = await getZaiAudio()
  if (!client) throw new Error("no speech SDK")
  const res = await withLlmTimeout(client.audio.asr.create({ file_base64: base64 }), ASR_TIMEOUT_MS)
  const text = res.text?.trim()
  if (!text) throw new Error("empty transcript")
  return text
}

async function zaiSpeak(text: string): Promise<string> {
  const client = await getZaiAudio()
  if (!client) throw new Error("no speech SDK")
  const res = await withLlmTimeout(
    client.audio.tts.create({ input: text, voice: process.env.VOICE_TTS_VOICE ?? "tongtong", speed: 1, response_format: "wav", stream: false }),
    TTS_TIMEOUT_MS
  )
  const buffer = Buffer.from(new Uint8Array(await res.arrayBuffer()))
  if (buffer.length === 0) throw new Error("empty audio")
  return buffer.toString("base64")
}

/** The active speech-to-text provider, or null when voice input is off. */
export async function resolveTranscriber(): Promise<Transcriber | null> {
  if (isAsrGatewayConfigured()) return { name: "gateway", transcribe: (b) => gatewayTranscribe(b) }
  const client = await getZaiAudio()
  if (client) return { name: "sandbox-zai", transcribe: (b) => zaiTranscribe(b) }
  return null
}

/** The active text-to-speech provider, or null when spoken replies are off. */
export async function resolveSpeaker(): Promise<Speaker | null> {
  if (isTtsGatewayConfigured()) return { name: "gateway", speak: (t) => gatewaySpeak(t) }
  const client = await getZaiAudio()
  if (client) return { name: "sandbox-zai", speak: (t) => zaiSpeak(t) }
  return null
}

/** Speaks the reply, honouring the provider's length cap. */
export async function speakReply(speaker: Speaker, reply: string): Promise<string> {
  return speaker.speak(speechInputCap(reply))
}
