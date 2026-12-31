"use client"

import { useState } from "react"
import { Mail } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { TeacherOverview } from "@/components/app/portal/teacher-overview"
import { TeacherClasses } from "@/components/app/portal/teacher-classes"
import { TeacherLessons } from "@/components/app/portal/teacher-lessons"
import { TeacherGradebook } from "@/components/app/portal/teacher-gradebook"
import { TeacherAssignments } from "@/components/app/portal/teacher-assignments"
import { TeacherPractice } from "@/components/app/portal/teacher-practice"
import { bi, type TeacherSummary } from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"
import { PortalError, PortalLoading, PortalTabs, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { ConcernsLink } from "@/components/app/portal/concerns-link"

type TabId = "overview" | "classes" | "lessons" | "grades" | "assignments" | "practice"

/**
 * Teacher portal dashboard: overview, my classes (+ attendance), lesson
 * workspace, gradebook and assignments. Fetches the teacher summary from
 * GET /api/v1/portal/summary; each tab loads its own resources.
 */
export function TeacherPortal() {
  const t = useT()
  const tp = t.teacherPortal
  const { locale } = useLocale()

  const summary = usePortalResource<TeacherSummary>(() => loadJson("/api/v1/portal/summary"))
  const [tab, setTab] = useState<TabId>("overview")
  const [gradebookClassId, setGradebookClassId] = useState<string | null>(null)

  function openGradebook(classId: string) {
    setGradebookClassId(classId)
    setTab("grades")
  }

  const tabs: { id: string; label: string }[] = [
    { id: "overview", label: t.portal.tabOverview },
    { id: "classes", label: tp.tabClasses },
    { id: "lessons", label: tp.tabLessons },
    { id: "grades", label: tp.tabGrades },
    { id: "assignments", label: tp.tabAssignments },
    { id: "practice", label: tp.tabPractice },
  ]

  const teacherName = summary.data ? bi(summary.data.teacher?.fullName, summary.data.teacher?.fullNameAr, locale) : ""

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">{tp.title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{tp.subtitle}</p>
        </div>
        {summary.data && (
          <div className="flex flex-wrap items-center gap-2">
            {summary.data.unreadMessages > 0 && (
              <Badge variant="info" className="gap-1.5">
                <Mail className="size-3" /> <span dir="ltr">{summary.data.unreadMessages}</span>{" "}
                {t.messages.unread}
              </Badge>
            )}
            {summary.data.unreadNotifications > 0 && (
              <Badge variant="warning">
                {t.notifications.unread.replace("{count}", String(summary.data.unreadNotifications))}
              </Badge>
            )}
            <Badge variant="secondary">
              {t.common.welcome}: {teacherName}
            </Badge>
          </div>
        )}
      </div>

      <PortalTabs tabs={tabs} active={tab} onChange={(id) => setTab(id as TabId)} />

      {tab === "overview" && <ConcernsLink />}

      {/* Summary-level states */}
      {summary.loading ? (
        <PortalLoading rows={5} />
      ) : summary.error ? (
        <PortalError message={summary.error} onRetry={summary.refetch} />
      ) : summary.data ? (
        <>
          {tab === "overview" && (
            <TeacherOverview summary={summary.data} onOpenLessons={() => setTab("lessons")} />
          )}
          {tab === "classes" && (
            <TeacherClasses
              classes={summary.data.classes}
              loading={false}
              error={null}
              onRetry={summary.refetch}
              onOpenGradebook={openGradebook}
            />
          )}
          {tab === "lessons" && <TeacherLessons todayLessons={summary.data.todayLessons} />}
          {tab === "grades" && (
            <TeacherGradebook
              classes={summary.data.classes}
              preselectedClassId={gradebookClassId}
              teacherId={summary.data.teacher?.id ?? null}
            />
          )}
          {tab === "assignments" && <TeacherAssignments onChanged={summary.refetch} />}
          {tab === "practice" && <TeacherPractice />}
        </>
      ) : null}
    </div>
  )
}
