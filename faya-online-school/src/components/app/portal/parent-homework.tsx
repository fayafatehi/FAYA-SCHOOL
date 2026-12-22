"use client"

import { Badge } from "@/components/ui/badge"
import { loadJson, PortalEmpty, PortalError, PortalLoading, PortalSection } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDate } from "@/lib/utils"
import {
  dueDateOf,
  examDateOf,
  examDurationOf,
  examTypeLabel,
  isLateSubmission,
  listOf,
  mySubmission,
  refName,
  submissionStatusInfo,
  useKeyedResource,
  type ChildSummary,
  type ExamItem,
  type ParentAssignmentItem,
} from "@/components/app/portal/parent-shared"

/**
 * Homework & exams tab — read-only view for MY selected child:
 * class assignments with the child's submission status + exam schedule.
 * Parents never submit or grade from here.
 */
export function ParentHomework({ child }: { child: ChildSummary }) {
  const t = useT()
  const { locale } = useLocale()
  const studentId = child.studentId

  const assignments = useKeyedResource<ParentAssignmentItem[]>(studentId, async () =>
    listOf<ParentAssignmentItem>(await loadJson(`/api/v1/assignments?studentId=${encodeURIComponent(studentId)}`))
  )
  const exams = useKeyedResource<ExamItem[]>(studentId, async () =>
    listOf<ExamItem>(await loadJson(`/api/v1/exams?studentId=${encodeURIComponent(studentId)}`))
  )

  const assignmentItems = assignments.data ?? []
  const examItems = exams.data ?? []

  return (
    <div className="space-y-4" data-testid="parent-homework">
      <PortalSection
        title={`${t.homework.title} — ${locale === "ar" ? child.fullNameAr ?? child.fullName ?? "—" : child.fullName ?? "—"}`}
      >
        {assignments.loading ? (
          <PortalLoading rows={3} />
        ) : assignments.error ? (
          <PortalError message={assignments.error} onRetry={assignments.refetch} />
        ) : assignmentItems.length === 0 ? (
          <PortalEmpty title={t.homework.noAssignments} />
        ) : (
          <div className="space-y-2">
            {assignmentItems.map((a) => {
              const sub = mySubmission(a, studentId)
              const status = submissionStatusInfo(t, sub)
              const late = isLateSubmission(dueDateOf(a), sub?.submittedAt)
              const due = dueDateOf(a)
              const graded = (sub?.status ?? "").toUpperCase() === "GRADED"
              const submitted = sub !== null
              return (
                <div key={a.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium">{(locale === "ar" ? a.titleAr ?? a.title : a.title) ?? "—"}</div>
                      <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                        <span>{refName(a.subject, locale)}</span>
                        {due && (
                          <span>
                            {t.homework.dueDate}: <span dir="ltr">{formatDate(due, locale)}</span>
                          </span>
                        )}
                        {a.maxScore != null && (
                          <span>
                            {t.homework.maxScore}: <span dir="ltr">{a.maxScore}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {late && <Badge variant="warning">{t.homework.submittedLate}</Badge>}
                      <Badge variant={status.variant === "default" ? "secondary" : status.variant}>{status.label}</Badge>
                    </div>
                  </div>
                  {submitted && (
                    <div className="text-muted-foreground mt-2 space-y-1 text-xs">
                      {sub?.submittedAt && (
                        <div>
                          {t.homework.submittedOn.replace("{date}", formatDate(sub.submittedAt, locale))}
                        </div>
                      )}
                      {graded && sub?.score != null && (
                        <div>
                          {t.homework.score}:{" "}
                          <span className="text-foreground font-display font-bold" dir="ltr">
                            {sub.score}
                            {a.maxScore != null ? ` / ${a.maxScore}` : ""}
                          </span>
                        </div>
                      )}
                      {graded && sub?.score == null && <div>{t.homework.awaitingGrading}</div>}
                      {graded && sub?.feedback && (
                        <div>
                          <span className="text-foreground">{t.homework.feedback}:</span> {sub.feedback}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>

      <PortalSection title={t.examsPortal.title}>
        {exams.loading ? (
          <PortalLoading rows={3} />
        ) : exams.error ? (
          <PortalError message={exams.error} onRetry={exams.refetch} />
        ) : examItems.length === 0 ? (
          <PortalEmpty title={t.examsPortal.noExams} />
        ) : (
          <div className="space-y-2">
            {examItems.map((e, i) => {
              const date = examDateOf(e)
              const minutes = examDurationOf(e)
              return (
                <div key={e.id ?? i} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3">
                  <div className="min-w-0">
                    <div className="font-medium">
                      {(locale === "ar" ? e.titleAr ?? e.title : e.title) || refName(e.subject, locale)}
                    </div>
                    <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                      <span>{refName(e.subject, locale)}</span>
                      {e.type && <span>{examTypeLabel(t, e.type)}</span>}
                    </div>
                  </div>
                  <div className="text-muted-foreground flex shrink-0 flex-wrap items-center gap-3 text-xs">
                    {date && (
                      <span>
                        {t.examsPortal.date}: <span dir="ltr">{formatDate(date, locale)}</span>
                      </span>
                    )}
                    {minutes != null && (
                      <span dir="ltr">
                        {t.examsPortal.duration}: {minutes} {t.examsPortal.minutes}
                      </span>
                    )}
                    {(e.totalScore ?? e.maxScore) != null && (
                      <span>
                        {t.examsPortal.totalScore}:{" "}
                        <span dir="ltr">{e.totalScore ?? e.maxScore}</span>
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>
    </div>
  )
}
