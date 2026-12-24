"use client"

import { useState } from "react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { StatCard } from "@/components/app/stat-card"
import { AttendanceTrendChart, StudentsByGradeChart, FinanceDonutChart } from "@/components/charts/dashboard-charts"
import { Users, BriefcaseBusiness, School as SchoolIcon, CalendarCheck, Wallet, AlertCircle } from "lucide-react"
import { formatDateTime, formatMoney } from "@/lib/utils"
import type { Dictionary } from "@/components/app/locale-provider"
import type { EarlyWarningRow, EarlyWarningSummary } from "@/lib/early-warning-server"

interface Dict {
  dashboard: Dictionary["dashboard"]
  announcements: Dictionary["announcements"]
  earlyWarning: Dictionary["earlyWarning"]
}

export function StatCards({
  locale,
  dict,
  stats,
}: {
  locale: string
  dict: Dict
  stats: { studentCount: number; staffCount: number; classCount: number; activeYear: string; avgAttendance: number; paidTotal: number; outstanding: number }
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <StatCard label={dict.dashboard.totalStudents} value={stats.studentCount} icon={Users} />
      <StatCard label={dict.dashboard.totalStaff} value={stats.staffCount} icon={BriefcaseBusiness} />
      <StatCard label={dict.dashboard.totalClasses} value={stats.classCount} icon={SchoolIcon} hint={stats.activeYear} />
      <StatCard
        label={dict.dashboard.attendanceRate}
        value={`${stats.avgAttendance}%`}
        icon={CalendarCheck}
        tone={stats.avgAttendance < 85 ? "danger" : "default"}
      />
      <StatCard label={dict.dashboard.feesCollected} value={formatMoney(stats.paidTotal, locale)} icon={Wallet} tone="default" />
      <StatCard label={dict.dashboard.feesOutstanding} value={formatMoney(stats.outstanding, locale)} icon={AlertCircle} tone="saffron" />
    </div>
  )
}

export function DashboardCharts({
  locale,
  dict,
  attendanceTrend,
  studentsByGrade,
  collected,
  outstanding,
}: {
  locale: string
  dict: Dict
  attendanceTrend: { day: string; rate: number }[]
  studentsByGrade: { grade: string; students: number }[]
  collected: number
  outstanding: number
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{dict.dashboard.attendanceTrend}</CardTitle>
        </CardHeader>
        <CardContent>
          <AttendanceTrendChart data={attendanceTrend} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{dict.dashboard.studentsByGrade}</CardTitle>
        </CardHeader>
        <CardContent>
          <StudentsByGradeChart data={studentsByGrade} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{dict.dashboard.financeOverview}</CardTitle>
        </CardHeader>
        <CardContent>
          <FinanceDonutChart collected={collected} outstanding={outstanding} />
          <div className="mt-2 flex justify-center gap-4 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-[#0B4F4A]" /> {dict.dashboard.collected}: {formatMoney(collected, locale)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-[#F2AE1C]" /> {dict.dashboard.outstanding}: {formatMoney(outstanding, locale)}
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

const ACTION_COLORS: Record<string, string> = {
  LOGIN: "default",
  LOGIN_FAILED: "destructive",
  MFA_FAILED: "destructive",
  LOGOUT: "secondary",
  CREATE: "success",
  UPDATE: "info",
  DELETE: "destructive",
  PAYMENT_RECORD: "success",
  INVOICE_CREATE: "info",
  EXPORT: "secondary",
} as const

export function ActivityPanel({
  dict,
  locale,
  logs,
}: {
  dict: Dict
  locale: string
  logs: { id: string; action: string; entity: string; user: string | null; createdAt: string }[]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{dict.dashboard.recentActivity}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {logs.length === 0 ? (
          <p className="text-muted-foreground text-sm">{dict.dashboard.noActivity}</p>
        ) : (
          logs.map((l) => (
            <div key={l.id} className="flex items-start justify-between gap-2 text-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge variant={(ACTION_COLORS[l.action] as "default") ?? "secondary"}>{l.action}</Badge>
                  <span className="truncate text-xs">{l.entity}</span>
                </div>
                <div className="text-muted-foreground mt-0.5 text-xs">{l.user ?? "—"}</div>
              </div>
              <span className="text-muted-foreground shrink-0 text-[11px]">{formatDateTime(l.createdAt, locale)}</span>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

const EVENT_LABELS: Record<string, string> = {
  EXAM: "EXAM",
  HOLIDAY: "HOLIDAY",
  MEETING: "MEETING",
  ACTIVITY: "ACTIVITY",
  DEADLINE: "DEADLINE",
}

export function EventsPanel({
  dict,
  locale,
  events,
}: {
  dict: Dict
  locale: string
  events: { id: string; title: string; titleAr: string | null; type: string; startAt: string }[]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{dict.dashboard.upcomingEvents}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {events.length === 0 ? (
          <p className="text-muted-foreground text-sm">{dict.dashboard.noEvents}</p>
        ) : (
          events.map((e) => (
            <div key={e.id} className="flex items-start justify-between gap-2 text-sm">
              <div className="min-w-0">
                <div className="truncate font-medium">{locale === "ar" && e.titleAr ? e.titleAr : e.title}</div>
                <Badge variant="outline" className="mt-1">
                  {EVENT_LABELS[e.type] ?? e.type}
                </Badge>
              </div>
              <span className="text-muted-foreground shrink-0 text-[11px]">{formatDateTime(e.startAt, locale)}</span>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

export function AnnouncementsPanel({
  dict,
  locale,
  items,
}: {
  dict: Dict
  locale: string
  items: { id: string; title: string; titleAr: string; body: string; bodyAr: string; pinned: boolean }[]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{dict.dashboard.latestAnnouncements}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <p className="text-muted-foreground text-sm">{dict.dashboard.noAnnouncements}</p>
        ) : (
          items.map((a) => (
            <div key={a.id} className="border-b pb-3 last:border-0 last:pb-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium">{locale === "ar" ? a.titleAr : a.title}</span>
                {a.pinned && <Badge variant="warning" className="shrink-0">★</Badge>}
              </div>
              <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">{locale === "ar" ? a.bodyAr : a.body}</p>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

/** Level → badge variant for the early-warning panel. */
const EW_LEVEL_VARIANT = {
  HIGH: "destructive",
  MEDIUM: "warning",
  LOW: "secondary",
} as const

function ewSignalText(code: string, value: number, signals: Dictionary["earlyWarning"]["signals"]): string {
  const template = signals[code as keyof typeof signals]
  if (!template) return code
  const formatted =
    code === "ATTENDANCE_LOW"
      ? `${value}%`
      : code === "MISSING_SUBMISSIONS"
        ? `${Math.round(value * 100)}%`
        : String(value)
  return template.replace("{value}", formatted)
}

/**
 * FUT-06 batch 2: early difficulty warning on the admin dashboard.
 * Server-rendered from computeEarlyWarningRows(); shows only when at least
 * one student has non-LOW risk so a healthy school keeps a clean dashboard.
 */
export function EarlyWarningPanel({
  dict,
  locale,
  data,
}: {
  dict: Dict
  locale: string
  data: { rows: EarlyWarningRow[]; summary: EarlyWarningSummary }
}) {
  const ew = dict.earlyWarning
  // FUT-06 batch 3: one-click alert to the admin family + homeroom teachers.
  const [notifyMsg, setNotifyMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [sending, setSending] = useState(false)

  async function sendAlerts() {
    setSending(true)
    setNotifyMsg(null)
    try {
      const res = await fetch("/api/v1/analytics/early-warning/notify", { method: "POST" })
      const json = await res.json()
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? "notify failed")
      const d = json.data as { notificationsCreated: number; recipients: number; notifiedStudentNos: string[] }
      if (d.notificationsCreated === 0) {
        setNotifyMsg({ kind: "ok", text: ew.notifyNothing })
      } else {
        setNotifyMsg({
          kind: "ok",
          text: ew.notifySuccess.replace("{recipients}", String(d.recipients)).replace("{count}", String(d.notifiedStudentNos.length)),
        })
      }
    } catch {
      setNotifyMsg({ kind: "error", text: ew.notifyError })
    } finally {
      setSending(false)
    }
  }

  const top = data.rows.filter((r) => r.level !== "LOW").slice(0, 5)
  if (top.length === 0) return null

  return (
    <Card data-testid="early-warning-panel">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{ew.title}</CardTitle>
        <Button size="sm" variant="outline" onClick={sendAlerts} disabled={sending} data-testid="early-warning-notify">
          {sending ? ew.notifySending : ew.notifyButton}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Badge variant="destructive">
            {data.summary.high} {ew.summaryHigh}
          </Badge>
          <Badge variant="warning">
            {data.summary.medium} {ew.summaryMedium}
          </Badge>
          <Badge variant="secondary">
            {data.summary.low} {ew.summaryLow}
          </Badge>
        </div>
        {notifyMsg && (
          <p
            className={notifyMsg.kind === "error" ? "text-destructive text-xs" : "text-xs text-emerald-700 dark:text-emerald-400"}
            data-testid="early-warning-notify-result"
          >
            {notifyMsg.text}
          </p>
        )}
        {top.map((row) => {
          const name = locale === "ar" && row.fullNameAr ? row.fullNameAr : row.fullName
          const className = row.classRoom ? (locale === "ar" && row.classRoom.nameAr ? row.classRoom.nameAr : row.classRoom.name) : null
          return (
            <div key={row.studentId} className="border-b pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {name}
                    {className && <span className="text-muted-foreground font-normal"> · {className}</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {row.signals.map((s) => (
                      <Badge key={s.code} variant="outline" className="text-[11px] font-normal">
                        {ewSignalText(s.code, s.value, ew.signals)}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-muted-foreground text-[11px]">
                    {ew.score}: <span dir="ltr">{row.score}</span>
                  </span>
                  <Badge variant={EW_LEVEL_VARIANT[row.level]}>{ew.level[row.level]}</Badge>
                </div>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
