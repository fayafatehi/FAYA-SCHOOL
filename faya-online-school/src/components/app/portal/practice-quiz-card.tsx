"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { PortalSection, PortalEmpty } from "@/components/app/portal/portal-shell"
import { useT, useLocale } from "@/components/app/locale-provider"
import type { PracticeQuestion, PracticeGrade, DifficultyBand } from "@/lib/practice-quiz"

interface QuizPayload {
  generatedAt: string
  quizToken: string | null
  questions: PracticeQuestion[]
  weakSubjectNames: string[]
  weakSubjectNamesAr: string[]
  poolSize: number
  difficulty: DifficultyBand | null
}

function pick(locale: string, en: string, ar: string | null | undefined): string {
  return locale === "ar" && ar ? ar : en
}

/**
 * FUT-05 batch 1: adaptive practice quiz for the student portal. Generates a
 * sanitized MCQ set server-side (weak subjects first), grades the submission
 * server-side, and reveals the correct answer only after checking.
 */
export function PracticeQuizCard() {
  const t = useT()
  const pq = t.practiceQuiz
  const { locale } = useLocale()

  const [quiz, setQuiz] = useState<QuizPayload | null>(null)
  const [grade, setGrade] = useState<(PracticeGrade & { withdrawn: string[] }) | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [generated, setGenerated] = useState(false)
  const [expired, setExpired] = useState(false)
  const [alreadySubmitted, setAlreadySubmitted] = useState(false)

  async function generate() {
    setBusy(true)
    setError(null)
    setGrade(null)
    setAnswers({})
    setExpired(false)
    setAlreadySubmitted(false)
    try {
      const res = await fetch("/api/v1/assistant/practice-quiz")
      const json = await res.json()
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? "generate failed")
      setQuiz(json.data as QuizPayload)
      setGenerated(true)
    } catch {
      setError(pq.error)
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (!quiz) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch("/api/v1/assistant/practice-quiz/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quizToken: quiz.quizToken, answers }),
      })
      const json = await res.json()
      if (json?.error?.code === "QUIZ_EXPIRED") {
        setExpired(true)
        return
      }
      // D2 — a quiz is handed in once: say so plainly, in the reader's
      // language, and offer the button for a new quiz.
      if (json?.error?.code === "QUIZ_ALREADY_SUBMITTED") {
        setAlreadySubmitted(true)
        return
      }
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? "submit failed")
      setGrade(json.data)
    } catch {
      setError(pq.error)
    } finally {
      setBusy(false)
    }
  }

  const gradeById = new Map((grade?.perQuestion ?? []).map((g) => [g.questionId, g]))

  return (
    <PortalSection title={pq.title}>
      <div className="space-y-3" data-testid="practice-quiz-card">
        {!generated && (
          <div>
            <Button size="sm" onClick={generate} disabled={busy} data-testid="practice-quiz-generate">
              {busy ? t.common.loading : pq.generate}
            </Button>
            {error && <p className="text-destructive mt-2 text-xs">{error}</p>}
          </div>
        )}

        {generated && quiz && quiz.questions.length === 0 && (
          <PortalEmpty title={pq.empty} hint={pq.emptyHint} />
        )}

        {generated && quiz && quiz.questions.length > 0 && (
          <>
            <p className="text-muted-foreground text-xs">
              {(quiz.weakSubjectNames.length > 0 ? pq.weakHint : pq.mixedHint).replace(
                "{subjects}",
                (locale === "ar" ? quiz.weakSubjectNamesAr : quiz.weakSubjectNames).join(locale === "ar" ? " و " : ", ")
              )}
            </p>
            {/* FUT-05 batch 4: the quiz aims at the student's practice accuracy */}
            {quiz.difficulty && (
              <p className="text-muted-foreground text-xs" data-testid="practice-quiz-difficulty">
                {pq.difficultyHint.replace("{level}", pq.difficultyLevel[quiz.difficulty])}
              </p>
            )}
            {quiz.questions.map((q, qi) => {
              const g = gradeById.get(q.id)
              return (
                <div key={q.id} className="border-b pb-3 last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">
                      {qi + 1}. {pick(locale, q.text, q.textAr)}
                    </p>
                    <Badge variant="outline" className="text-xs font-normal">
                      {pick(locale, q.subjectName, q.subjectNameAr)}
                    </Badge>
                  </div>
                  <div className="mt-2 space-y-1">
                    {q.options.map((opt, oi) => {
                      const checked = answers[q.id] === String(oi)
                      const isCorrect = g !== undefined && g.correctIndex === oi
                      return (
                        <label
                          key={oi}
                          className={
                            "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm " +
                            (g
                              ? isCorrect
                                ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950"
                                : checked
                                  ? "border-destructive bg-red-50 dark:bg-red-950"
                                  : "border-border"
                              : checked
                                ? "border-primary"
                                : "border-border")
                          }
                        >
                          <input
                            type="radio"
                            name={`q-${q.id}`}
                            className="accent-primary"
                            checked={checked}
                            disabled={Boolean(grade)}
                            onChange={() => setAnswers((a) => ({ ...a, [q.id]: String(oi) }))}
                          />
                          <span>{opt}</span>
                        </label>
                      )
                    })}
                  </div>
                  {g && (
                    <p className={"mt-1 text-xs " + (g.correct ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")} data-testid="practice-quiz-feedback">
                      {g.correct
                        ? pq.correct
                        : pq.incorrect.replace("{answer}", g.correctText !== null ? g.correctText : `#${g.correctIndex ?? "?"}`)}
                    </p>
                  )}
                  {grade?.withdrawn.includes(q.id) && <p className="text-muted-foreground mt-1 text-xs">{pq.withdrawn}</p>}
                </div>
              )
            })}

            {grade ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold" data-testid="practice-quiz-result">
                  {pq.score.replace("{earned}", String(grade.earned)).replace("{total}", String(grade.total))}
                </p>
                <Button size="sm" variant="outline" onClick={generate} disabled={busy}>
                  {pq.regenerate}
                </Button>
              </div>
            ) : expired ? (
              <div className="space-y-2">
                <p className="text-destructive text-sm">{pq.expired}</p>
                <Button size="sm" variant="outline" onClick={generate} disabled={busy}>
                  {pq.regenerate}
                </Button>
              </div>
            ) : alreadySubmitted ? (
              <div className="space-y-2">
                <p className="text-destructive text-sm" data-testid="practice-quiz-already">
                  {pq.alreadySubmitted}
                </p>
                <Button size="sm" variant="outline" onClick={generate} disabled={busy} data-testid="practice-quiz-new">
                  {pq.regenerate}
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Button size="sm" onClick={submit} disabled={busy || Object.keys(answers).length === 0} data-testid="practice-quiz-submit">
                  {pq.submit}
                </Button>
                {error && <p className="text-destructive text-xs">{error}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </PortalSection>
  )
}
