"use client"

import { BookOpenCheck, CalendarClock, ClipboardList, Mail } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { StatCard } from "@/components/app/stat-card"
import { PortalSection, PortalEmpty, PortalError, PortalLoading } from "@/components/app/portal/portal-shell"
import { StudyCoachCard } from "@/components/app/portal/study-coach-card"
import { StudyChatCard } from "@/components/app/portal/study-chat-card"
import { PracticeQuizCard } from "@/components/app/portal/practice-quiz-card"
import { PronunciationCard } from "@/components/app/portal/pronunciation-card"
import { AchievementsCards } from "@/components/app/portal/achievements-cards"
import { FamilyTransportCard } from "@/components/app/portal/family-transport-card"
import { FamilyHandoverCard } from "@/components/app/portal/family-handover-card"
import { useLocale, useT } from "@/components/app/locale-provider"
import {
  DateText,
  gradeTypeLabel,
  isLate,
  pick,
  refName,
  type StudentSummary,
} from "@/components/app/portal/student-shared"

/** Submission status badge shared by overview + homework (t.homework keys). */
export function SubmissionBadge({
  status,
  late,
  notSubmittedLabel,
}: {
  status: string
  late?: boolean
  notSubmittedLabel: string
}) {
  const t = useT()
  const h = t.homework
  if (status === "GRADED") {
    return (
      <Badge variant="success">
        {h.statusGraded}
        {late ? ` · ${h.late}` : ""}
      </Badge>
    )
  }
  if (status === "PENDING") {
    return (
      <Badge variant="warning">
        {h.statusPending}
        {late ? ` · ${h.late}` : ""}
      </Badge>
    )
  }
  if (status === "SUBMITTED") {
    return (
      <Badge variant="info">
        {h.submitted}
        {late ? ` · ${h.late}` : ""}
      </Badge>
    )
  }
  return <Badge variant="secondary">{notSubmittedLabel}</Badge>
}

export function StudentOverview({
  summary,
  loading,
  error,
  refetch,
}: {
  summary: StudentSummary | null
  loading: boolean
  error: string | null
  refetch: () => void
}) {
  const t = useT()
  const p = t.portal
  const { locale } = useLocale()

  if (loading) {
    return (
      <div className="space-y-4">
        <PortalLoading rows={2} />
        <PortalLoading rows={4} />
      </div>
    )
  }
  if (error || !summary) {
    return <PortalError message={error ?? t.common.errorGeneric} onRetry={refetch} />
  }

  // The API documents a student:null payload (session user without a linked
  // student record) — render a graceful state instead of crashing.
  if (!summary.student) {
    return (
      <Card>
        <CardContent className="p-5 text-center text-sm text-muted-foreground">
          {t.portal.studentProfileMissing}
        </CardContent>
      </Card>
    )
  }

  const studentName = pick(locale, summary.student.fullName, summary.student.fullNameAr)
  const pendingCount = summary.upcomingAssignments.filter((a) => !a.mySubmission).length

  return (
    <div className="space-y-4" data-testid="student-overview">
      {/* welcome */}
      <Card>
        <CardContent className="p-5">
          <h2 className="font-display text-xl font-bold tracking-tight">
            {t.common.welcome}, {studentName}
          </h2>
          <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span>
              {p.myClass}: {summary.classRoom ? refName(locale, summary.classRoom) : p.notEnrolled}
            </span>
            <span dir="ltr" className="font-mono text-xs">
              {summary.student.studentNo}
            </span>
          </p>
        </CardContent>
      </Card>

      {/* FUT-04: rule-based study coach built from FUT-06 signals + grades + homework */}
      <StudyCoachCard />

      {/* FUT-04 batch 3: conversational AI study assistant (provider-gated server side) */}
      <StudyChatCard />

      {/* FUT-05: adaptive practice quiz from the question bank (weak subjects first) */}
      <PracticeQuizCard />

      {/* FUT-07 batch 2: Arabic pronunciation coach (speak and score) */}
      <PronunciationCard />

      {/* FUT-09: badge shelf + digital portfolio */}
      <AchievementsCards />

      {/* FUT-10: where is my bus */}
      <FamilyTransportCard />

      {/* FUT-10 batch 2: my signed handover records */}
      <FamilyHandoverCard />

      {/* stat cards */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label={p.myAttendanceRate}
          value={summary.attendanceRate === null ? "—" : `${summary.attendanceRate}%`}
          icon={BookOpenCheck}
          tone={summary.attendanceRate !== null && summary.attendanceRate < 85 ? "danger" : "default"}
        />
        <StatCard label={t.messages.inbox} value={summary.unreadMessages} icon={Mail} tone={summary.unreadMessages > 0 ? "saffron" : "default"} />
        <StatCard
          label={t.notifications.title}
          value={summary.unreadNotifications}
          icon={CalendarClock}
          tone={summary.unreadNotifications > 0 ? "saffron" : "default"}
        />
        <StatCard label={p.assignmentsDue} value={pendingCount} icon={ClipboardList} tone="default" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* upcoming assignments */}
        <PortalSection title={p.assignmentsDue}>
          {summary.upcomingAssignments.length === 0 ? (
            <PortalEmpty title={t.homework.noAssignments} />
          ) : (
            <ul className="space-y-2">
              {summary.upcomingAssignments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{pick(locale, a.title, a.titleAr)}</div>
                    <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                      <span>{refName(locale, a.subject)}</span>
                      {a.dueDate && (
                        <span>
                          {p.due}: <DateText date={a.dueDate} locale={locale} />
                        </span>
                      )}
                    </div>
                  </div>
                  <SubmissionBadge
                    status={a.mySubmission?.status ?? ""}
                    late={isLate(a.dueDate, a.mySubmission?.submittedAt ?? undefined)}
                    notSubmittedLabel={t.homework.notSubmitted}
                  />
                </li>
              ))}
            </ul>
          )}
        </PortalSection>

        {/* upcoming exams */}
        <PortalSection title={t.examsPortal.upcoming}>
          {summary.upcomingExams.length === 0 ? (
            <PortalEmpty title={t.examsPortal.noExams} />
          ) : (
            <ul className="space-y-2">
              {summary.upcomingExams.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{pick(locale, e.title, e.titleAr)}</div>
                    <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                      <span>{refName(locale, e.subject)}</span>
                      <span>
                        <DateText date={e.examDate} locale={locale} />
                      </span>
                      <span dir="ltr">
                        {e.durationMin} {t.examsPortal.minutes}
                      </span>
                    </div>
                  </div>
                  <Badge variant="outline">
                    <span dir="ltr">
                      {t.examsPortal.totalScore}: {e.totalScore}
                    </span>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </PortalSection>
      </div>

      {/* recent grades mini table */}
      <PortalSection title={p.recentGrades}>
        {summary.recentGrades.length === 0 ? (
          <PortalEmpty title={t.grades.noRecords} />
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-start text-xs">
                  <th className="p-2 text-start font-medium">{p.subject}</th>
                  <th className="p-2 text-start font-medium">{p.type}</th>
                  <th className="p-2 text-start font-medium">{p.score}</th>
                  <th className="p-2 text-start font-medium">{t.common.date}</th>
                </tr>
              </thead>
              <tbody>
                {summary.recentGrades.map((g) => (
                  <tr key={g.id} className="border-b last:border-0">
                    <td className="p-2">{refName(locale, g.subject)}</td>
                    <td className="p-2">
                      <Badge variant="outline">{gradeTypeLabel(t.grades, g.type)}</Badge>
                    </td>
                    <td className="p-2 font-display font-bold" dir="ltr">
                      {g.score}/{g.maxScore}
                    </td>
                    <td className="text-muted-foreground p-2 text-xs">
                      <DateText date={g.createdAt} locale={locale} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PortalSection>
    </div>
  )
}
