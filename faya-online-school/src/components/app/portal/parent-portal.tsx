"use client"

import { useState } from "react"
import { Bell, Mail, Users } from "lucide-react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useLocale, useT } from "@/components/app/locale-provider"
import { loadJson, PortalEmpty, PortalError, PortalLoading, PortalTabs, usePortalResource } from "@/components/app/portal/portal-shell"
import { ConcernsLink } from "@/components/app/portal/concerns-link"
import {
  childName,
  type ChildSummary,
  type PortalSummary,
} from "@/components/app/portal/parent-shared"
import { ParentOverview } from "@/components/app/portal/parent-overview"
import { ParentConsents } from "@/components/app/portal/parent-consents"
import { ConsentsWaitingBadge } from "@/components/app/portal/parent-consents"
import { ParentHomework } from "@/components/app/portal/parent-homework"
import { ParentResults } from "@/components/app/portal/parent-results"
import { ParentFees } from "@/components/app/portal/parent-fees"
import { ParentAbsences } from "@/components/app/portal/parent-absences"
import { ParentAppointments } from "@/components/app/portal/parent-appointments"
import { ParentMessages } from "@/components/app/portal/parent-messages"

type TabId = "overview" | "homework" | "results" | "fees" | "absences" | "appointments" | "messages" | "consents"

const ALL_CHILDREN = "all"

export function ParentPortal() {
  const t = useT()
  const { locale } = useLocale()

  const summary = usePortalResource<PortalSummary>(() => loadJson<PortalSummary>("/api/v1/portal/summary"))

  const [tab, setTab] = useState<TabId>("overview")
  // Child selection made in the header; "all" is meaningful on the overview
  // tab only — detail tabs fall back to the first child.
  const [childId, setChildId] = useState<string>(ALL_CHILDREN)

  const children: ChildSummary[] = (summary.data?.children ?? []).filter((c) => !!c?.studentId)
  const effectiveChild: ChildSummary | null =
    children.find((c) => c.studentId === childId) ?? children[0] ?? null

  const tabs = [
    { id: "overview" as const, label: t.portal.tabOverview },
    { id: "homework" as const, label: t.portal.tabHomework },
    { id: "results" as const, label: t.portal.tabResults },
    { id: "fees" as const, label: t.portal.tabFees },
    { id: "absences" as const, label: t.portal.tabAbsences },
    { id: "appointments" as const, label: t.portal.tabAppointments },
    { id: "messages" as const, label: t.portal.tabMessages },
    { id: "consents" as const, label: t.consents.title },
  ]

  const unreadMessages = summary.data?.unreadMessages ?? 0
  const unreadNotifications = summary.data?.unreadNotifications ?? 0

  // Header switcher value: overview allows the "all children" sentinel,
  // detail tabs always point at a concrete child (first child fallback).
  const switcherValue = tab === "overview" ? (childId === ALL_CHILDREN || children.some((c) => c.studentId === childId) ? childId : ALL_CHILDREN) : (effectiveChild?.studentId ?? ALL_CHILDREN)

  return (
    <div className="space-y-5" data-testid="parent-portal">
      {/* header: title + unread indicators + child switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">{t.portal.title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t.portal.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unreadMessages > 0 && (
            <span className="bg-muted text-muted-foreground inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium">
              <Mail className="size-3.5" />
              <span>{t.messages.title}</span>
              <span className="bg-destructive text-destructive-foreground inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white" dir="ltr">
                {unreadMessages}
              </span>
            </span>
          )}
          {unreadNotifications > 0 && (
            <span className="bg-muted text-muted-foreground inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium">
              <Bell className="size-3.5" />
              <span>{t.notifications.title}</span>
              <span className="bg-destructive text-destructive-foreground inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white" dir="ltr">
                {unreadNotifications}
              </span>
            </span>
          )}
          {children.length > 0 && (
            <Select value={switcherValue} onValueChange={(v) => setChildId(v)}>
              <SelectTrigger size="sm" className="w-52" aria-label={t.portal.chooseChild} data-testid="parent-child-switcher">
                <Users className="size-3.5" />
                <SelectValue placeholder={t.portal.chooseChild} />
              </SelectTrigger>
              <SelectContent>
                {tab === "overview" && <SelectItem value={ALL_CHILDREN}>{t.portal.allChildren}</SelectItem>}
                {children.map((c) => (
                  <SelectItem key={c.studentId} value={c.studentId}>
                    {childName(c, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      <PortalTabs
        tabs={tabs}
        active={tab}
        onChange={(id) => setTab(id as TabId)}
      />

      {tab === "overview" && <ConcernsLink />}

      {/* gated states for the shared summary resource */}
      {summary.loading ? (
        <PortalLoading rows={4} />
      ) : summary.error ? (
        <PortalError message={summary.error} onRetry={summary.refetch} />
      ) : children.length === 0 ? (
        <PortalEmpty title={t.portal.noChildren} />
      ) : (
        <>
          {tab === "overview" && <ConsentsWaitingBadge />}
          {tab === "overview" && (
            <ParentOverview
              selected={childId === ALL_CHILDREN ? children : effectiveChild ? [effectiveChild] : children}
              allChildren={children}
            />
          )}
          {tab === "homework" && effectiveChild && <ParentHomework child={effectiveChild} />}
          {tab === "results" && effectiveChild && <ParentResults child={effectiveChild} />}
          {tab === "fees" && effectiveChild && <ParentFees child={effectiveChild} />}
          {tab === "absences" && effectiveChild && <ParentAbsences child={effectiveChild} />}
          {tab === "appointments" && <ParentAppointments defaultStudentId={effectiveChild?.studentId ?? null} allChildren={children} />}
          {tab === "messages" && <ParentMessages />}
          {tab === "consents" && <ParentConsents />}
        </>
      )}
    </div>
  )
}
