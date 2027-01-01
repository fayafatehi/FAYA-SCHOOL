"use client"

import Link from "next/link"
import { useState, useRef } from "react"
import { useT } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { Button } from "@/components/ui/button"
import { ApiError } from "@/components/app/api-client"
import { Mic, Send, Square, ShieldAlert, HeartHandshake } from "lucide-react"
import type { CoachCard } from "@/lib/study-coach"
import { stripDangerTurns } from "@/lib/student-safety"

interface StudyCoachPayload {
  role: string
  generatedAt: string
  chatEnabled: boolean
  voiceEnabled: boolean
  assistant: string | null
  students: CoachCard[]
}

interface ChatTurn {
  role: "user" | "assistant"
  content: string
}

interface VoiceReply {
  transcript: string
  reply: string
  provider: string
  audio?: { data: string; mimeType: string }
}

/**
 * FUT-04 batch 3: the conversational half of the study assistant, mounted in
 * the student portal only (parents keep the read-only coach card). FUT-07
 * batch 1 adds the microphone: the question is recorded in the browser,
 * transcribed server-side, answered through the same guardrailed pipeline,
 * and the reply is spoken back when the TTS provider is available. The
 * server stores nothing — no audio, no transcript, no conversation.
 */
export function StudyChatCard() {
  const t = useT()
  const sc = t.studyChat

  const resource = usePortalResource<StudyCoachPayload>(() =>
    loadJson<StudyCoachPayload>("/api/v1/assistant/study-coach")
  )

  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<"rateLimited" | "unavailable" | "schoolOff" | "consentMissing" | "dailyLimit" | "error" | "voice" | "noSpeech" | null>(null)
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  if (resource.loading) return null
  if (resource.error || !resource.data) return null
  // L3.8: the reason comes before the student writes anything.
  const closed = resource.data.assistant && resource.data.assistant !== "READY" ? mapError(resource.data.assistant) : null
  if (closed) {
    return (
      <PortalSection title={sc.title}>
        <div data-testid="study-chat-closed">
          <PortalEmpty title={sc[closed]} />
        </div>
      </PortalSection>
    )
  }
  if (!resource.data.chatEnabled) {
    return (
      <PortalSection title={sc.title}>

        <PortalEmpty title={sc.unavailable} hint={sc.unavailableHint} />
      </PortalSection>
    )
  }

  const lang = () => (document.documentElement.lang === "ar" ? "ar" : "en")

  function mapError(code: string): "rateLimited" | "unavailable" | "schoolOff" | "consentMissing" | "dailyLimit" | "error" | "voice" | "noSpeech" {
    if (code === "RATE_LIMITED") return "rateLimited"
    // L3.8: the specific reason the server decided, in the student's words.
    if (code === "AI_OFF") return "schoolOff"
    if (code === "AI_CONSENT_REQUIRED") return "consentMissing"
    if (code === "DAILY_LIMIT") return "dailyLimit"
    if (code === "ASSISTANT_UNAVAILABLE" || code === "VOICE_UNAVAILABLE") return "unavailable"
    if (code === "VOICE_NO_SPEECH") return "noSpeech"
    if (code === "VOICE_TRANSCRIBE_ERROR") return "voice"
    return "error"
  }

  async function send() {
    const content = input.trim()
    if (!content || sending) return
    setError(null)
    setSending(true)
    // L3.3: the client strips its own history too — every user turn that
    // carried a danger sign and the answers after it never travel again.
    const history: ChatTurn[] = [...stripDangerTurns(turns), { role: "user" as const, content }].slice(-18)
    try {
      const res = await loadJson<{ reply: string }>("/api/v1/assistant/study-chat", {
        method: "POST",
        body: JSON.stringify({ messages: history, lang: lang() }),
      })
      setTurns([...history, { role: "assistant", content: res.reply }])
      setInput("")
    } catch (e) {
      setError(mapError(e instanceof ApiError ? e.code : "ERROR"))
    } finally {
      setSending(false)
    }
  }

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const result = String(reader.result)
        resolve(result.slice(result.indexOf(",") + 1))
      }
      reader.onerror = () => reject(new Error("read failed"))
      reader.readAsDataURL(blob)
    })
  }

  async function startVoice() {
    if (recording) return
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : ""
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        void sendVoice(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }))
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
    } catch {
      // No microphone or permission denied — the text input keeps working.
      setError("voice")
    }
  }

  function stopVoice() {
    recorderRef.current?.stop()
    setRecording(false)
  }

  async function sendVoice(blob: Blob) {
    if (blob.size === 0) return
    setTranscribing(true)
    try {
      const base64 = await blobToBase64(blob)
      const res = await loadJson<VoiceReply>("/api/v1/assistant/study-chat/voice", {
        method: "POST",
        body: JSON.stringify({
          audio: base64,
          mimeType: blob.type.split(";")[0],
          lang: lang(),
          wantAudio: true,
          // K6.8 + L3.3: the conversation continues — the last turns travel
          // with the voice question, stripped of any dangerous turn and its
          // answers, exactly as the text chat sends them.
          history: stripDangerTurns(turns).slice(-8),
        }),
      })
      setTurns((prev) => [...prev, { role: "user" as const, content: res.transcript }, { role: "assistant" as const, content: res.reply }].slice(-18))
      if (res.audio) {
        const player = new Audio(`data:${res.audio.mimeType};base64,${res.audio.data}`)
        void player.play().catch(() => {})
      }
    } catch (e) {
      setError(mapError(e instanceof ApiError ? e.code : "ERROR"))
    } finally {
      setTranscribing(false)
    }
  }

  const busy = sending || transcribing

  return (
    <PortalSection title={sc.title}>
      <div className="space-y-3" data-testid="study-chat-card">
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs" data-testid="chat-review-notice">
        <ShieldAlert className="size-3.5" /> {sc.reviewNotice}
      </p>
      {turns.length === 0 && <p className="text-muted-foreground text-sm">{sc.greeting}</p>}
        {turns.map((turn, i) =>
          turn.role === "assistant" ? (
            <div
              key={i}
              data-testid="study-chat-reply"
              className="rounded-lg border bg-background px-3 py-2 text-sm whitespace-pre-wrap"
            >
              {turn.content}
            </div>
          ) : (
            <div key={i} className="bg-primary/10 text-primary-foreground ml-8 rounded-lg px-3 py-2 text-sm whitespace-pre-wrap">
              {turn.content}
            </div>
          )
        )}
        {(sending || transcribing) && <p className="text-muted-foreground text-sm">{transcribing ? sc.voiceTranscribing : sc.thinking}</p>}
        {recording && <p className="text-destructive text-sm" data-testid="study-chat-recording">{sc.voiceListening}</p>}
        {error && (
          <p className="text-destructive text-sm" data-testid="study-chat-error">
            {sc[error]}
          </p>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <textarea
            data-testid="study-chat-input"
            className="border-input focus-visible:ring-ring max-h-32 min-h-9 flex-1 resize-y rounded-md border bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2"
            placeholder={sc.placeholder}
            value={input}
            rows={2}
            maxLength={1000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
          />
          {resource.data.voiceEnabled && (
            <Button
              type="button"
              size="sm"
              variant={recording ? "destructive" : "outline"}
              disabled={busy}
              onClick={recording ? stopVoice : () => void startVoice()}
              aria-label={recording ? sc.voiceStop : sc.voiceRecord}
              title={recording ? sc.voiceStop : sc.voiceRecord}
              data-testid="study-chat-mic"
            >
              {recording ? <Square className="size-4" /> : <Mic className="size-4" />}
            </Button>
          )}
          <Button type="submit" size="sm" disabled={busy || input.trim().length === 0} data-testid="study-chat-send">
            <Send className="size-4" />
            {sc.send}
          </Button>
          <Link href="/safety/report" className="text-primary inline-flex items-center gap-1.5 text-sm font-medium hover:underline" data-testid="chat-concern-link">
            <HeartHandshake className="size-4" /> {sc.concernButton}
          </Link>
        </form>
        <p className="text-muted-foreground text-xs">{sc.disclaimer}</p>
      </div>
    </PortalSection>
  )
}
