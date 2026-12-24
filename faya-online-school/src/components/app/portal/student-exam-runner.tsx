"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { AlarmClock, ArrowLeft, CloudOff, CheckCircle2, Send } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { PortalError, PortalLoading, loadJson } from "@/components/app/portal/portal-shell"
import { ApiError } from "@/components/app/api-client"
import { useLocale, useT } from "@/components/app/locale-provider"
import { DateText, pick, type ExamItem } from "@/components/app/portal/student-shared"
import { readLocalAnswers, unsavedAnswers, writeLocalAnswers } from "@/lib/exam-local-copy"

interface AttemptQuestion {
  id: string
  type: string
  text: string
  textAr: string | null
  options: string[]
  points: number
}

interface AttemptState {
  active: boolean
  attemptId?: string
  attemptNo?: number
  startedAt?: string
  remainingSeconds?: number
  durationMin?: number
  questions?: AttemptQuestion[]
  answers?: Record<string, string>
}

interface SubmitOutcome {
  submitted: boolean
  attemptNo: number
  status: string
  objectiveScore: number
  objectiveMax: number
  manualMax: number
  score: number | null
  grade: string | null
}

const AUTOSAVE_MS = 15_000
const RETRY_MS = 10_000

/**
 * Online exam delivery (Phase 6): server-owned countdown, autosave, auto-submit.
 * Answers the server has not confirmed are kept on the device and the student
 * is told. Submitting sends the answers themselves, not only the request.
 */
export function ExamRunner({ exam, onBack }: { exam: ExamItem; onBack: () => void }) {
  const t = useT()
  const a = t.lmsAdmin
  const x = t.examsPortal
  const { locale } = useLocale()

  const [state, setState] = useState<AttemptState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [remaining, setRemaining] = useState<number | null>(null)
  const [outcome, setOutcome] = useState<SubmitOutcome | "received" | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  // What the server has confirmed, so the rest can be shown as not saved.
  const [confirmed, setConfirmed] = useState<Record<string, string>>({})
  const [submitFailures, setSubmitFailures] = useState(0)
  const attemptId = state?.attemptId
  const unsaved = unsavedAnswers(answers, confirmed)
  const unsavedCount = Object.keys(unsaved).length

  // Latest values for timers, which outlive single renders.
  const latest = useRef({ answers, confirmed })
  useEffect(() => {
    latest.current = { answers, confirmed }
  }, [answers, confirmed])

  // Keep the unconfirmed answers on the device.
  useEffect(() => {
    if (attemptId && !outcome) writeLocalAnswers(attemptId, unsavedAnswers(answers, confirmed))
  }, [attemptId, answers, confirmed, outcome])

  // Opens an attempt, putting back answers this device kept and the server lacks.
  const open = useCallback((s: AttemptState) => {
    const fromServer = s.answers ?? {}
    setState(s)
    setConfirmed(fromServer)
    setAnswers({ ...fromServer, ...(s.attemptId ? readLocalAnswers(s.attemptId) : {}) })
    setRemaining(s.remainingSeconds ?? (s.durationMin ?? 0) * 60)
  }, [])

  const save = useCallback(async () => {
    const sent = latest.current.answers
    if (Object.keys(unsavedAnswers(sent, latest.current.confirmed)).length === 0) return true
    try {
      await loadJson(`/api/v1/exams/${exam.id}/attempt`, { method: "PATCH", body: JSON.stringify({ answers: sent }) })
      setConfirmed(sent)
      setSaveFailed(false)
      return true
    } catch {
      setSaveFailed(true)
      return false
    }
  }, [exam.id])

  const submit = useCallback(async () => {
    setSubmitting(true)
    try {
      const res = await loadJson<SubmitOutcome>(`/api/v1/exams/${exam.id}/attempt/submit`, {
        method: "POST",
        body: JSON.stringify({ answers: latest.current.answers }),
      })
      if (attemptId) writeLocalAnswers(attemptId, {})
      setOutcome(res)
      toast.success(a.saved)
    } catch (e) {
      // An earlier try may have reached the server although its answer was lost.
      if (submitFailures > 0 && e instanceof ApiError && e.code === "NOT_FOUND") {
        if (attemptId) writeLocalAnswers(attemptId, {})
        setOutcome("received")
      } else {
        setSubmitFailures((n) => n + 1)
        toast.error((e as Error).message)
      }
    } finally {
      setSubmitting(false)
    }
  }, [exam.id, attemptId, submitFailures, a.saved])

  // Initial state: resume an active attempt or open the start screen.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const s = await loadJson<AttemptState>(`/api/v1/exams/${exam.id}/attempt`)
        if (cancelled) return
        if (s.active && s.questions) open(s)
        else setState(null)
      } catch (e) {
        if (!cancelled) setError((e as Error).message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [exam.id, open])

  // Countdown.
  useEffect(() => {
    if (remaining === null || remaining <= 0 || outcome) return
    const id = setTimeout(() => setRemaining((r) => (r === null ? null : r - 1)), 1000)
    return () => clearTimeout(id)
  }, [remaining, outcome])

  // Auto-submit at zero, and again every few seconds until it arrives.
  const timeOver = remaining !== null && remaining <= 0
  useEffect(() => {
    if (!timeOver || outcome || submitting) return
    const id = setTimeout(() => void submit(), submitFailures === 0 ? 0 : RETRY_MS)
    return () => clearTimeout(id)
  }, [timeOver, outcome, submitting, submitFailures, submit])

  // Periodic autosave, and at once when the connection comes back.
  useEffect(() => {
    if (!state?.active || outcome || timeOver) return
    const id = setInterval(() => void save(), AUTOSAVE_MS)
    const online = () => void save()
    window.addEventListener("online", online)
    return () => {
      clearInterval(id)
      window.removeEventListener("online", online)
    }
  }, [state?.active, outcome, timeOver, save])

  const start = async () => {
    setLoading(true)
    setError(null)
    try {
      const s = await loadJson<AttemptState>(`/api/v1/exams/${exam.id}/attempt`, { method: "POST" })
      if (!s.active || !s.questions) throw new Error(x.noExams)
      open(s)
    } catch (e) {
      const msg = (e as Error).message
      if (msg.includes("already in progress")) {
        // Resume instead of failing.
        const resumed = await loadJson<AttemptState>(`/api/v1/exams/${exam.id}/attempt`).catch(() => null)
        if (resumed?.active && resumed.questions) open(resumed)
        else setError(msg)
      } else {
        const code = e instanceof ApiError ? e.code : ""
        setError(code === "EXAM_CLOSED" ? x.closed : code === "NO_ATTEMPTS_LEFT" ? x.noAttemptsLeft : msg)
      }
    } finally {
      setLoading(false)
    }
  }

  const saveNow = async () => {
    if (await save()) toast.success(a.saved)
    else toast.error(x.notSaved)
  }

  if (loading) return <PortalLoading rows={3} />
  if (error) return <PortalError message={error} onRetry={onBack} />

  if (outcome) {
    return (
      <div className="space-y-4" data-testid="exam-outcome">
        <Button size="sm" variant="outline" onClick={onBack}>
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.back}
        </Button>
        {outcome === "received" ? (
          <p className="rounded-lg border p-4 text-center text-sm">{x.received}</p>
        ) : (
        <div className="rounded-lg border p-4 text-center">
          <p className="text-muted-foreground text-sm">{a.examPublish}</p>
          <p className="mt-1 text-2xl font-bold" dir="ltr">
            {outcome.status === "SUBMITTED"
              ? `${outcome.objectiveScore} / ${outcome.objectiveMax + outcome.manualMax}`
              : `${outcome.score ?? outcome.objectiveScore} / ${outcome.objectiveMax + outcome.manualMax}`}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {outcome.status === "SUBMITTED" ? a.statPending : `${a.rcLetter}: ${outcome.grade ?? "—"}`}
          </p>
        </div>
        )}
      </div>
    )
  }

  if (!state?.active || !state.questions) {
    return (
      <div className="space-y-4" data-testid="exam-start">
        <Button size="sm" variant="outline" onClick={onBack}>
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.back}
        </Button>
        <div className="rounded-lg border p-6 text-center">
          <h3 className="text-base font-semibold">{pick(locale, exam.title, exam.titleAr)}</h3>
          <p className="text-muted-foreground mt-2 text-sm">
            <span dir="ltr">{exam.durationMin}</span> {x.minutes} · <span dir="ltr">{exam.totalScore}</span> {x.totalScore}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {exam.closesAt ? <>{x.closesAt}: <DateText date={exam.closesAt} time locale={locale} /> · </> : null}
            {x.attempts}: <span dir="ltr">{exam.attemptsUsed ?? 0} / {exam.maxAttempts}</span>
          </p>
          <Button className="mt-4" onClick={start}>{a.examStart}</Button>
        </div>
      </div>
    )
  }

  const questions = state.questions
  const answeredCount = questions.filter((q) => (answers[q.id] ?? "").trim().length > 0).length
  const mm = Math.floor((remaining ?? 0) / 60)
  const ss = (remaining ?? 0) % 60

  return (
    <div className="space-y-4" data-testid="exam-runner">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/95 px-3 py-2 backdrop-blur">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.back}
        </Button>
        <div className="flex items-center gap-2">
          <Badge variant={remaining !== null && remaining < 60 ? "destructive" : "info"}>
            <AlarmClock className="size-3" />
            <span dir="ltr">{String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}</span>
          </Badge>
          <span className="text-muted-foreground text-xs" dir="ltr">
            {answeredCount}/{questions.length}
          </span>
          {saveFailed && unsavedCount > 0 ? (
            <Badge variant="destructive" data-testid="exam-not-saved"><CloudOff className="size-3" /> {x.notSavedShort}</Badge>
          ) : (
            <Badge variant="secondary" data-testid="exam-save-state">
              {unsavedCount === 0 ? <CheckCircle2 className="size-3" /> : null} {unsavedCount === 0 ? x.savedShort : x.savingSoon}
            </Badge>
          )}
        </div>
      </div>

      {(saveFailed && unsavedCount > 0) || submitFailures > 0 ? (
        <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {submitFailures > 0 ? x.notSubmitted : x.notSaved}
        </p>
      ) : null}

      <ol className="space-y-3">
        {questions.map((q, i) => (
          <li key={q.id} className="rounded-lg border p-3">
            <p className="text-sm font-medium">
              <span dir="ltr">{i + 1}.</span> {pick(locale, q.text, q.textAr)}{" "}
              <span className="text-muted-foreground">(<span dir="ltr">{q.points}</span>)</span>
            </p>
            {q.type === "MCQ" || q.type === "TRUE_FALSE" ? (
              <div className="mt-2 grid gap-1.5">
                {q.options.map((opt, oi) => (
                  <label key={oi} className="flex cursor-pointer items-center gap-2 rounded border px-3 py-1.5 text-sm hover:bg-accent">
                    <input
                      type="radio"
                      name={`q_${q.id}`}
                      checked={answers[q.id] === opt}
                      onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                      className="size-4"
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            ) : (
              <Textarea
                rows={q.type === "ESSAY" ? 4 : 2}
                className="mt-2"
                value={answers[q.id] ?? ""}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder={t.homework.contentPlaceholder}
              />
            )}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={saveNow}>{t.common.save}</Button>
        <Button onClick={() => void submit()} disabled={submitting} className="gap-1.5">
          <Send className="size-4" /> {t.homework.submit}
        </Button>
      </div>
    </div>
  )
}
