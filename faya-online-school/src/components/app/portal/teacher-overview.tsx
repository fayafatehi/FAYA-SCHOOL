"use client"

import { BookOpen, CalendarClock, ClipboardList, Users } from "lucide-react"

import { StatCard } from "@/components/app/stat-card"
import { EarlyWarningCard } from "@/components/app/portal/early-warning-card"
import { TeacherCoachCard } from "@/components/app/portal/teacher-coach-card"
import { TeacherAttendanceAnalyticsCard } from "@/components/app/portal/teacher-attendance-analytics"
import { TeacherBadgesCard } from "@/components/app/portal/teacher-badges-card"
import { TeacherPortfolioCard } from "@/components/app/portal/teacher-portfolio-card"
import { TeacherLessonPlansCard } from "@/components/app/portal/teacher-lesson-plans-card"
import { PortalEmpty, PortalSection } from "@/components/app/portal/portal-shell"
import { TeacherAppointments } from "@/components/app/portal/teacher-appointments"
import { bi, timeLabel, type TeacherSummary } from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"

/**
 * Overview tab: greeting, stat cards, today's schedule and a pending
 * appointments preview with quick approve / decline.
 */
export function TeacherOverview({
  summary,
  onOpenLessons,
}: {
  summary: TeacherSummary
  onOpenLessons: () => void
}) {
  const t = useT()
  const tp = t.teacherPortal
  const { locale } = useLocale()

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={tp.tabClasses} value={summary.classes.length} icon={Users} />
        <StatCard label={tp.todaySchedule} value={summary.todayLessons.length} icon={BookOpen} />
        <StatCard
          label={tp.ungradedSubmissions}
          value={summary.ungradedCount}
          icon={ClipboardList}
          tone={summary.ungradedCount > 0 ? "danger" : "default"}
        />
        <StatCard
          label={tp.pendingAppointments}
          value={summary.pendingAppointments}
          icon={CalendarClock}
          tone={summary.pendingAppointments > 0 ? "saffron" : "default"}
        />
      </div>

      <PortalSection
        title={tp.todaySchedule}
        action={
          summary.todayLessons.length > 0 ? (
            <button
              type="button"
              onClick={onOpenLessons}
              className="text-primary hover:underline text-xs font-medium"
            >
              {t.portal.viewAll}
            </button>
          ) : undefined
        }
      >
        {summary.todayLessons.length === 0 ? (
          <PortalEmpty title={tp.noSlotsToday} />
        ) : (
          <div className="space-y-2">
            {summary.todayLessons.map((lesson, i) => (
              <div
                key={`${lesson.startTime}-${i}`}
                className="flex flex-col gap-1 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-semibold" dir="ltr">
                    {timeLabel(lesson.startTime)}–{timeLabel(lesson.endTime)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {bi(lesson.subject?.name, lesson.subject?.nameAr, locale)}
                    </div>
                    <div className="text-muted-foreground truncate text-xs">
                      {bi(lesson.classRoom?.name, lesson.classRoom?.nameAr, locale)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </PortalSection>

      <EarlyWarningCard />

      {/* FUT-04 batch 2: which students need attention first + the suggested next step */}
      <TeacherCoachCard />

      {/* C3: attendance analytics for the teacher's own classes (server-scoped) */}
      <TeacherAttendanceAnalyticsCard />

      {/* C4: give and take back badges for the students of their own classes */}
      <TeacherBadgesCard summary={summary} />

      {/* C5: read, add and comment on the portfolios of their own students */}
      <TeacherPortfolioCard summary={summary} />
      <TeacherLessonPlansCard />

      <TeacherAppointments compact />
    </div>
  )
}
