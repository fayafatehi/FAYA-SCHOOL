"use client"

import { useState } from "react"

import { PortalTabs, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { useT } from "@/components/app/locale-provider"
import { StudentOverview } from "@/components/app/portal/student-overview"
import { StudentCourses } from "@/components/app/portal/student-courses"
import { StudentHomework } from "@/components/app/portal/student-homework"
import { StudentExams } from "@/components/app/portal/student-exams"
import { StudentResults } from "@/components/app/portal/student-results"
import { StudentMessages } from "@/components/app/portal/student-messages"
import { StudentNotifications } from "@/components/app/portal/student-notifications"
import { asItems, type NotificationItem, type StudentSummary } from "@/components/app/portal/student-shared"
import { ConcernsLink } from "@/components/app/portal/concerns-link"

/** Student portal dashboard: overview, courses, homework, exams, results, messages. */
export function StudentPortal() {
  const t = useT()
  const p = t.portal

  const [tab, setTab] = useState("overview")

  const summary = usePortalResource(async () => loadJson<StudentSummary>("/api/v1/portal/summary"))
  const notifications = usePortalResource(async () =>
    asItems<NotificationItem>(await loadJson("/api/v1/notifications"))
  )

  const tabs = [
    { id: "overview", label: p.tabOverview },
    { id: "courses", label: p.tabCourses },
    { id: "homework", label: p.tabHomework },
    { id: "exams", label: p.tabExams },
    { id: "results", label: p.tabResults },
    { id: "messages", label: p.tabMessages },
  ]

  return (
    <div className="space-y-4" data-testid="student-portal">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">{p.title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{p.subtitle}</p>
        </div>
        <div className="flex items-center gap-1">
          <StudentNotifications
            data={notifications.data ?? []}
            loading={notifications.loading}
            error={notifications.error}
            refetch={notifications.refetch}
            fallbackCount={summary.data?.unreadNotifications ?? 0}
          />
        </div>
      </div>

      <PortalTabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === "overview" && <ConcernsLink />}

      {tab === "overview" && (
        <StudentOverview
          summary={summary.data}
          loading={summary.loading}
          error={summary.error}
          refetch={summary.refetch}
        />
      )}
      {tab === "courses" && <StudentCourses />}
      {tab === "homework" && <StudentHomework />}
      {tab === "exams" && <StudentExams />}
      {tab === "results" && <StudentResults />}
      {tab === "messages" && <StudentMessages />}
    </div>
  )
}
