"use client"

import { useMemo, useState } from "react"
import { CalendarDays, Clock, LogIn, Type } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import {
  DateText,
  asItems,
  examTypeLabel,
  pick,
  refName,
  toDayKey,
  type ExamItem,
} from "@/components/app/portal/student-shared"
import { ExamRunner } from "@/components/app/portal/student-exam-runner"

const EMPTY: ExamItem[] = []

/** Exams tab: my class exam schedule grouped by date. */
export function StudentExams() {
  const t = useT()
  const e = t.examsPortal
  const { locale } = useLocale()

  const exams = usePortalResource(async () => asItems<ExamItem>(await loadJson("/api/v1/exams")))
  const items = exams.data ?? EMPTY
  const [activeExam, setActiveExam] = useState<ExamItem | null>(null)

  const groups = useMemo(() => {
    const map = new Map<string, ExamItem[]>()
    for (const ex of items) {
      const key = toDayKey(ex.examDate)
      const list = map.get(key) ?? []
      list.push(ex)
      map.set(key, list)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [items])

  // Keep this below every hook: opening an exam must not change how many run.
  if (activeExam) {
    return <ExamRunner exam={activeExam} onBack={() => setActiveExam(null)} />
  }

  if (exams.loading) return <PortalLoading rows={4} />
  if (exams.error) return <PortalError message={exams.error} onRetry={exams.refetch} />
  if (groups.length === 0) return <PortalEmpty title={e.noExams} hint={e.upcoming} />
  return (
    <div className="space-y-4" data-testid="student-exams">
      <PortalSection title={e.title}>
        <div className="space-y-5">
          {groups.map(([day, items]) => (
            <div key={day}>
              <div className="text-muted-foreground mb-2 flex items-center gap-2 text-xs font-semibold uppercase">
                <CalendarDays className="size-3.5" />
                <DateText date={day} locale={locale} />
              </div>
              <ul className="space-y-2">
                {items.map((ex) => (
                  <li key={ex.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{pick(locale, ex.title, ex.titleAr)}</div>
                      <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span>{refName(locale, ex.subject)}</span>
                        {ex.classRoom ? <span>{refName(locale, ex.classRoom)}</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        <Type className="size-3" /> {examTypeLabel(t.grades, ex.type)}
                      </Badge>
                      <Badge variant="secondary">
                        <Clock className="size-3" />
                        <span dir="ltr">
                          {ex.durationMin} {e.minutes}
                        </span>
                      </Badge>
                      <Badge variant="info">
                        {e.totalScore}: <span dir="ltr">{ex.totalScore}</span>
                      </Badge>
                      {ex.closesAt ? (
                        <Badge variant={new Date(ex.closesAt) <= new Date() ? "secondary" : "outline"}>
                          {e.closesAt}: <DateText date={ex.closesAt} time locale={locale} />
                        </Badge>
                      ) : null}
                      <Badge variant="outline">
                        {e.attempts}: <span dir="ltr">{ex.attemptsUsed ?? 0} / {ex.maxAttempts}</span>
                      </Badge>
                      <Button size="sm" onClick={() => setActiveExam(ex)}>
                        <LogIn className="size-3.5" /> {t.lmsAdmin.examStart}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </PortalSection>
    </div>
  )
}
