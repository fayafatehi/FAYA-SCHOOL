"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { AlarmClock, ArrowLeft, Send } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { PortalError, PortalLoading, loadJson } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { pick, type ExamItem } from "@/components/app/portal/student-shared"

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

/** Online exam delivery (Phase 6): server-owned countdown, autosave, auto-submit. */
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
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // Latest answers for the autosave timer, which outlives single renders.
  const answersRef = useRef(answers)
  useEffect(() => {
    answersRef.current = answers
  }, [answers])

  const submit = useCallback(async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      const res = await loadJson<SubmitOutcome>(`/api/v1/exams/${exam.id}/attempt/submit`, { method: "POST" })
      setOutcome(res)
      toast.success(a.saved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }, [exam.id, submitting, a.saved])

  // Initial state: resume an active attempt or open the start screen.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const s = await loadJson<AttemptState>(`/api/v1/exams/${exam.id}/attempt`)
        if (cancelled) return
        if (s.active && s.questions) {
          setState(s)
          setAnswers(s.answers ?? {})
          setRemaining(s.remainingSeconds ?? 0)
        } else {
          setState(null)
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [exam.id])

  // Countdown + auto-submit at zero.
  useEffect(() => {
    if (remaining === null || outcome) return
    if (remaining <= 0) {
      void submit()
      return
    }
    const id = setTimeout(() => setRemaining((r) => (r === null ? null : r - 1)), 1000)
    return () => clearTimeout(id)
  }, [remaining, outcome, submit])

  // Periodic autosave.
  useEffect(() => {
    if (!state?.active || outcome) return
    const id = setInterval(async () => {
      try {
        await loadJson(`/api/v1/exams/${exam.id}/attempt`, {
          method: "PATCH",
          body: JSON.stringify({ answers: answersRef.current }),
        })
      } catch {
        // save failures are non-fatal; the next tick retries
      }
    }, AUTOSAVE_MS)
    return () => clearInterval(id)
  }, [state?.active, outcome, exam.id])

  const start = async () => {
    setLoading(true)
    setError(null)
    try {
      const s = await loadJson<AttemptState>(`/api/v1/exams/${exam.id}/attempt`, { method: "POST" })
      if (!s.active || !s.questions) throw new Error(x.noExams)
      setState(s)
      setAnswers(s.answers ?? {})
      setRemaining(s.remainingSeconds ?? s.durationMin! * 60)
    } catch (e) {
      const msg = (e as Error).message
      if (msg.includes("already in progress")) {
        // Resume instead of failing.
        const resumed = await loadJson<AttemptState>(`/api/v1/exams/${exam.id}/attempt`).catch(() => null)
        if (resumed?.active && resumed.questions) {
          setState(resumed)
          setAnswers(resumed.answers ?? {})
          setRemaining(resumed.remainingSeconds ?? 0)
        } else {
          setError(msg)
        }
      } else {
        setError(msg)
      }
    } finally {
      setLoading(false)
    }
  }

  const saveNow = async () => {
    try {
      await loadJson(`/api/v1/exams/${exam.id}/attempt`, {
        method: "PATCH",
        body: JSON.stringify({ answers }),
      })
      toast.success(a.saved)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (loading) return <PortalLoading rows={3} />
  if (error) return <PortalError message={error} onRetry={onBack} />

  if (outcome) {
    return (
      <div className="space-y-4" data-testid="exam-outcome">
        <Button size="sm" variant="outline" onClick={onBack}>
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.back}
        </Button>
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
        </div>
      </div>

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
