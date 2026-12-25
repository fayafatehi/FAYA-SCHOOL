"use client"

import { useCallback, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { toDateString } from "@/lib/utils"
import { bi } from "@/components/app/portal/teacher-shared"

// C3 — attendance analytics in the TEACHER portal: the same counting as the
// admin analytics tab, scoped by the API to the classes the teacher actually
// teaches (homeroom + class-subject). No class filter and no CSV export —
// teachers hold attendance:read but not attendance:export.

interface AnalyticsPayload {
  period: { from: string; to: string }
  previousPeriod: { from: string; to: string }
  countedSessions: number
  previousSessions: number
  current: { counts: { records: number; late: number; absent: number; excused: number }; pct: number | null }
  previous: { counts: { records: number }; pct: number | null }
  deltaPct: number | null
  classes: { classRoomId: string; className: string; classNameAr: string; counts: { records: number; late: number; absent: number; excused: number }; pct: number | null }[]
  weekdays: { dayOfWeek: number; counts: { records: number }; pct: number | null }[]
  months: { month: string; counts: { records: number }; pct: number | null }[]
  frequentLateness: { studentId: string; fullName: string; fullNameAr: string | null; className: string; classNameAr: string; late: number }[]
  risingAbsences: { studentId: string; fullName: string; fullNameAr: string | null; className: string; classNameAr: string; currentAbsences: number; previousAbsences: number }[]
}

export function TeacherAttendanceAnalyticsCard() {
  const t = useT()
  const at = t.attendanceAnalytics
  const base = t.attendance
  const { locale } = useLocale()

  const [today] = useState(() => Date.now())
  const [from, setFrom] = useState(() => toDateString(new Date(today - 29 * 86_400_000)))
  const [to, setTo] = useState(() => toDateString(new Date(today)))
  const [data, setData] = useState<AnalyticsPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const payload = await apiRequest<AnalyticsPayload>(`/api/v1/analytics/attendance?from=${from}&to=${to}`)
      setData(payload)
      setLoaded(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [from, to, t.common.errorGeneric])

  const pctText = (p: number | null) => (p === null ? at.noData : `${p}%`)
  const pctTone = (p: number | null) => (p === null ? "text-muted-foreground" : p >= 90 ? "text-emerald-600" : p >= 75 ? "text-amber-600" : "text-destructive")
  return (
    <Card data-testid="teacher-attendance-analytics">
      <CardContent className="pt-6">
        <h3 className="mb-3 text-sm font-semibold">{at.title}</h3>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="tea-ana-from">{at.from}</Label>
            <Input id="tea-ana-from" type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tea-ana-to">{at.to}</Label>
            <Input id="tea-ana-to" type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
          <Button onClick={load} disabled={loading} data-testid="teacher-attendance-load">
            {loading ? t.common.loading : at.load}
          </Button>
        </div>

        {!loaded || !data ? (
          <p className="text-muted-foreground text-sm">{at.pickHint}</p>
        ) : (
          <div className="space-y-4">
            <p className="text-muted-foreground text-sm">
              {at.countedHint}: {data.countedSessions} · {at.countedRule}
            </p>
            <div className="flex flex-wrap gap-3 text-sm">
              <span>
                {at.rate}: <b className={pctTone(data.current.pct)} dir="ltr">{pctText(data.current.pct)}</b>
              </span>
              <span className="text-muted-foreground">
                {at.previous} ({data.previousPeriod.from} → {data.previousPeriod.to}):{" "}
                <b className={pctTone(data.previous.pct)} dir="ltr">{pctText(data.previous.pct)}</b>
              </span>
              {data.deltaPct !== null && (
                <Badge variant={data.deltaPct >= 0 ? "success" : "warning"} dir="ltr">
                  {data.deltaPct >= 0 ? "▲" : "▼"} {Math.abs(data.deltaPct)}%
                </Badge>
              )}
            </div>

            <div className="w-full overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b text-start text-xs">
                    <th className="p-2 text-start font-medium">{base.classLabel}</th>
                    <th className="p-2 text-center font-medium">{at.records}</th>
                    <th className="p-2 text-center font-medium">{base.lateShort}</th>
                    <th className="p-2 text-center font-medium">{base.absentShort}</th>
                    <th className="p-2 text-end font-medium">{at.rate}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.classes.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-muted-foreground p-4 text-center text-sm">{at.noData}</td>
                    </tr>
                  ) : (
                    data.classes.map((c) => (
                      <tr key={c.classRoomId} className="border-b last:border-0">
                        <td className="p-2">{bi(c.className, c.classNameAr, locale)}</td>
                        <td className="p-2 text-center">{c.counts.records}</td>
                        <td className="p-2 text-center">{c.counts.late}</td>
                        <td className="p-2 text-center">{c.counts.absent}</td>
                        <td className={`text-end font-semibold ${pctTone(c.pct)}`} dir="ltr">{pctText(c.pct)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <h4 className="mb-1.5 text-sm font-semibold">{at.frequentLateness}</h4>
                {data.frequentLateness.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.noneFound}</p>
                ) : (
                  <ul className="space-y-1 text-sm" data-testid="teacher-frequent-lateness">
                    {data.frequentLateness.map((r) => (
                      <li key={r.studentId} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                        <span>{bi(r.fullName, r.fullNameAr, locale)}</span>
                        <Badge variant="warning" dir="ltr">{r.late}×</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4 className="mb-1.5 text-sm font-semibold">{at.risingAbsences}</h4>
                {data.previousSessions === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.previousNone}</p>
                ) : data.risingAbsences.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.noneFound}</p>
                ) : (
                  <ul className="space-y-1 text-sm" data-testid="teacher-rising-absences">
                    {data.risingAbsences.map((r) => (
                      <li key={r.studentId} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                        <span>{bi(r.fullName, r.fullNameAr, locale)}</span>
                        <Badge variant="destructive" dir="ltr">
                          {r.previousAbsences} → {r.currentAbsences}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
