"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Mic, Square } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { PortalSection } from "@/components/app/portal/portal-shell"
import { useT } from "@/components/app/locale-provider"
import type { PracticeLine, PracticeDifficulty, PronunciationScore } from "@/lib/pronunciation"

interface LinesPayload {
  recommended: PracticeDifficulty | null
  assistant: string
  groups: { difficulty: PracticeDifficulty; lines: PracticeLine[] }[]
}

interface AttemptResult extends PronunciationScore {
  lineId: string
  transcript: string
}

// FUT-07 batch 2: the Arabic pronunciation coach for the student portal.
// Pick a line, read it aloud, and the coach compares what the transcriber
// heard with the target — word by word, with the transcript always shown.
// The mic degrades honestly: without it (or when voice is not configured)
// the notice appears and the lines stay readable.

export function PronunciationCard() {
  const t = useT()
  const pc = t.pronunciation

  const [payload, setPayload] = useState<LinesPayload | null>(null)
  const [difficulty, setDifficulty] = useState<PracticeDifficulty | null>(null)
  const [line, setLine] = useState<PracticeLine | null>(null)
  const [result, setResult] = useState<AttemptResult | null>(null)
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch("/api/v1/assistant/pronunciation/lines")
        const json = await res.json()
        if (!res.ok || !json?.ok) throw new Error("lines failed")
        const data = json.data as LinesPayload
        if (cancelled) return
        setPayload(data)
        setDifficulty(data.recommended ?? "WORDS")
      } catch {
        if (!cancelled) setError(pc.requestError)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [pc.requestError])

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const s = String(reader.result)
        resolve(s.slice(s.indexOf(",") + 1))
      }
      reader.onerror = () => reject(new Error("read failed"))
      reader.readAsDataURL(blob)
    })
  }

  const closedReason = useCallback(
    (code: string): string | null =>
      code === "AI_OFF" ? pc.schoolOff : code === "AI_CONSENT_REQUIRED" ? pc.consentMissing : code === "DAILY_LIMIT" ? pc.dailyLimit : null,
    [pc],
  )

  const sendAttempt = useCallback(
    async (blob: Blob) => {
      if (!line || blob.size === 0) return
      setBusy(true)
      setError(null)
      try {
        const base64 = await blobToBase64(blob)
        const res = await fetch("/api/v1/assistant/pronunciation/attempt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lineId: line.id, audio: base64, mimeType: blob.type.split(";")[0] }),
        })
        const json = await res.json()
        if (!json?.ok) {
          const code = json?.error?.code ?? "ERROR"
          setError(
            code === "VOICE_UNAVAILABLE"
              ? pc.voiceUnavailable
              : code === "VOICE_NO_SPEECH"
                ? pc.noSpeech
                : code === "VOICE_TRANSCRIBE_ERROR"
                  ? pc.transcribeError
                  : code === "RATE_LIMITED"
                    ? pc.rateLimited
                    // L3.8: the specific reason the gate said no.
                    : closedReason(code) ?? pc.requestError,
          )
          return
        }
        setResult(json.data as AttemptResult)
      } catch {
        setError(pc.requestError)
      } finally {
        setBusy(false)
      }
    },
    [line, pc, closedReason],
  )

  function startRecording() {
    if (recording) return
    setError(null)
    setResult(null)
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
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
          void sendAttempt(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }))
        }
        recorderRef.current = recorder
        recorder.start()
        setRecording(true)
      })
      .catch(() => setError(pc.micDenied))
  }

  function stopRecording() {
    recorderRef.current?.stop()
    setRecording(false)
  }

  // L3.8: why the microphone is closed, before anybody records.
  const closed = payload && payload.assistant !== "READY" ? closedReason(payload.assistant) : null
  const groups = payload?.groups ?? []
  const shown = groups.filter((g) => g.difficulty === difficulty).flatMap((g) => g.lines)

  return (
    <PortalSection title={pc.title}>
      <div className="space-y-3" data-testid="pronunciation-card">
        {!payload && !error && <p className="text-muted-foreground text-sm">{pc.loading}</p>}
        {error && !recording && <p className="text-destructive text-sm">{error}</p>}
        {closed && <p className="text-sm" data-testid="pronunciation-closed">{closed}</p>}
        {payload && (
          <>
            {payload.recommended && (
              <p className="text-muted-foreground text-xs">{pc.recommendedHint}</p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {groups.map((g) => (
                <Button
                  key={g.difficulty}
                  size="sm"
                  variant={difficulty === g.difficulty ? "default" : "outline"}
                  onClick={() => setDifficulty(g.difficulty)}
                  data-testid={`pronunciation-difficulty-${g.difficulty.toLowerCase()}`}
                >
                  {g.difficulty === "LETTERS" ? pc.letters : g.difficulty === "WORDS" ? pc.words : pc.sentences}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {shown.map((l) => (
                <Button
                  key={l.id}
                  size="sm"
                  variant={line?.id === l.id ? "secondary" : "ghost"}
                  className="border"
                  onClick={() => {
                    setLine(l)
                    setResult(null)
                    setError(null)
                  }}
                  data-testid={`pronunciation-line-${l.id}`}
                >
                  <span dir="rtl">{l.text}</span>
                </Button>
              ))}
            </div>
          </>
        )}
        {line && (
          <div className="space-y-3 rounded-lg border bg-background px-4 py-3" data-testid="pronunciation-practice">
            <div>
              <p className="text-muted-foreground text-xs">{pc.target}</p>
              <p dir="rtl" className="mt-1 text-xl leading-relaxed">{line.text}</p>
              <p className="text-muted-foreground text-xs">{line.translationEn}</p>
            </div>
            {!closed && <div className="flex items-center gap-2">
              {recording ? (
                <Button size="sm" variant="destructive" onClick={stopRecording} data-testid="pronunciation-stop">
                  <Square className="size-4" />
                  {pc.micStop}
                </Button>
              ) : (
                <Button size="sm" onClick={startRecording} disabled={busy} data-testid="pronunciation-record">
                  <Mic className="size-4" />
                  {pc.micStart}
                </Button>
              )}
              {recording && <span className="text-sm text-destructive">{pc.recording}</span>}
              {busy && <span className="text-muted-foreground text-sm">{pc.scoring}</span>}
            </div>}
            {error && recording === false && busy === false && result === null && (
              <p className="text-destructive text-sm">{error}</p>
            )}
            {result && (
              <div className="space-y-2 border-t pt-3" data-testid="pronunciation-result">
                <div className="flex items-center gap-2">
                  <Badge variant={result.band === "EXCELLENT" ? "default" : result.band === "GOOD" ? "secondary" : "destructive"} data-testid={`pronunciation-band-${result.band.toLowerCase()}`}>
                    {result.band === "EXCELLENT" ? pc.scoreExcellent : result.band === "GOOD" ? pc.scoreGood : pc.scorePractice}
                  </Badge>
                  <span className="text-sm font-medium" dir="ltr">{result.score}%</span>
                </div>
                <p className="text-muted-foreground text-xs">
                  {pc.heardTitle}: <span dir="rtl">{result.transcript}</span>
                </p>
                <div className="flex flex-wrap gap-1.5" dir="rtl">
                  {result.words.map((w, i) => (
                    <Badge
                      key={i}
                      variant={w.status === "OK" ? "default" : w.status === "CLOSE" ? "warning" : "destructive"}
                      title={w.heard ? `${pc.heardTitle}: ${w.heard}` : undefined}
                      data-testid={`pronunciation-word-${w.status.toLowerCase()}`}
                    >
                      {w.word}
                      {w.status === "CLOSE" && w.heard && <span className="ms-1 opacity-70" dir="rtl">← {w.heard}</span>}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </PortalSection>
  )
}
