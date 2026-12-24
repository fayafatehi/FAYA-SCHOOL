"use client"

import { Badge } from "@/components/ui/badge"
import { useLocale, useT } from "@/components/app/locale-provider"
import { PracticeSwitch } from "@/components/app/practice-switch"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { bi } from "@/components/app/portal/teacher-shared"

interface PracticeQuestionRow {
  id: string
  text: string
  textAr: string | null
  points: number
  practiceAllowed: boolean
  usedInExam: boolean
  subject: { id: string; name: string; nameAr: string | null } | null
}

/** Practice questions tab: the teacher picks which questions students may practise. */
export function TeacherPractice() {
  const t = useT()
  const pq = t.practiceQuestions
  const { locale } = useLocale()
  const questions = usePortalResource(async () => (await loadJson<{ items: PracticeQuestionRow[] }>("/api/v1/question-bank/practice")).items)

  if (questions.loading && !questions.data) return <PortalLoading rows={4} />
  if (questions.error) return <PortalError message={questions.error} onRetry={questions.refetch} />
  if (!questions.data?.length) return <PortalEmpty title={pq.empty} hint={pq.emptyHint} />
  return (
    <div data-testid="teacher-practice">
      <PortalSection title={pq.title}>
        <p className="text-muted-foreground mb-4 text-sm">{pq.hint}</p>
        <ul className="space-y-2">
          {questions.data.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{bi(q.text, q.textAr, locale)}</p>
                {q.subject && (
                  <Badge variant="outline" className="mt-1">
                    {bi(q.subject.name, q.subject.nameAr, locale)}
                  </Badge>
                )}
              </div>
              <PracticeSwitch question={q} onChanged={questions.refetch} />
            </li>
          ))}
        </ul>
      </PortalSection>
    </div>
  )
}
