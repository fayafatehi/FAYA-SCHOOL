"use client"

import { useCallback, useEffect, useState } from "react"
import { QrCode, CheckCircle2, XCircle } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { toDateString } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Absence approval queue (attendance:approve)
// ---------------------------------------------------------------------------

interface AbsenceRow {
  id: string
  student: { id: string; studentNo: string; fullName: string; fullNameAr: string | null }
  date: string
  className: string
  classNameAr: string
  status: string
  absenceReason: string | null
  note: string | null
  approvalStatus: string
}

export function AbsenceApprovalPanel() {
  const t = useT()
  const a = t.absence
  const sa = t.staffAttendance
  const { locale } = useLocale()

  const [filter, setFilter] = useState("PENDING")
  const [rows, setRows] = useState<AbsenceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [acting, setActing] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: AbsenceRow[] }>(
        `/api/v1/attendance/absences?approvalStatus=${filter}`
      )
      setRows(data.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [filter, t.common.errorGeneric])

  useEffect(() => {
    load()
  }, [load])

  async function decide(row: AbsenceRow, decision: "APPROVED" | "REJECTED") {
    setActing(row.id)
    try {
      await apiRequest(`/api/v1/attendance/absences/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ decision }),
      })
      toast.success(decision === "APPROVED" ? a.approved : a.rejectedNote)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setActing(null)
    }
  }

  const filterLabel = (v: string) =>
    v === "PENDING" ? sa.stPending : v === "APPROVED" ? sa.stApproved : sa.stRejected

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="mb-4 flex items-center gap-2">
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="PENDING">{filterLabel("PENDING")}</SelectItem>
              <SelectItem value="APPROVED">{filterLabel("APPROVED")}</SelectItem>
              <SelectItem value="REJECTED">{filterLabel("REJECTED")}</SelectItem>
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-xs">{rows.length}</span>
        </div>

        {loading ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
        ) : rows.length === 0 ? (
          <div className="text-muted-foreground py-10 text-center text-sm">{a.empty}</div>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">
                      {locale === "ar" && r.student.fullNameAr ? r.student.fullNameAr : r.student.fullName}
                    </span>
                    <span className="text-muted-foreground font-mono text-xs" dir="ltr">
                      {r.student.studentNo}
                    </span>
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-xs">
                    {locale === "ar" ? r.classNameAr : r.className} · {r.date.slice(0, 10)}
                    {r.status === "LATE" ? ` · ${t.attendance.late}` : ` · ${t.attendance.absent}`}
                    {r.absenceReason ? ` · ${r.absenceReason}` : ""}
                    {r.note ? ` · ${r.note}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {r.approvalStatus !== "PENDING" && (
                    <Badge variant={r.approvalStatus === "APPROVED" ? "success" : "destructive"}>
                      {filterLabel(r.approvalStatus)}
                    </Badge>
                  )}
                  {r.approvalStatus === "PENDING" && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={acting === r.id}
                        onClick={() => decide(r, "APPROVED")}
                      >
                        <CheckCircle2 className="size-3.5 text-emerald-600" /> {a.approve}
                      </Button>
                      <Button size="sm" variant="outline" disabled={acting === r.id} onClick={() => decide(r, "REJECTED")}>
                        <XCircle className="text-destructive size-3.5" /> {a.reject}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Monthly attendance summary (attendance:read)
// ---------------------------------------------------------------------------

interface SummaryRow {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  className: string
  classNameAr: string
  gradeLevel: number
  present: number
  late: number
  absent: number
  excused: number
  total: number
  rate: number | null
}

export function MonthlySummaryPanel({ classes }: { classes: { id: string; name: string; nameAr: string }[] }) {
  const t = useT()
  const at = t.attendance
  const { locale } = useLocale()

  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [classId, setClassId] = useState("all")
  const [rows, setRows] = useState<SummaryRow[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ month })
      if (classId !== "all") params.set("classRoomId", classId)
      const data = await apiRequest<{ items: SummaryRow[] }>(`/api/v1/attendance/summary?${params.toString()}`)
      setRows(data.items)
      setLoaded(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [month, classId, t.common.errorGeneric])

  const rateTone = (r: number) => (r >= 90 ? "text-emerald-600" : r >= 75 ? "text-amber-600" : "text-destructive")

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="month">{at.monthLabel}</Label>
            <Input id="month" type="month" dir="ltr" value={month} onChange={(e) => setMonth(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1.5">
            <Label>{at.classLabel}</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{at.allClasses}</SelectItem>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "ar" ? c.nameAr : c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={load} disabled={loading}>
            {loading ? t.common.loading : at.summaryFor}
          </Button>
        </div>

        {loading ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
        ) : !loaded ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{at.pickHint}</div>
        ) : rows.length === 0 ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{at.noSummary}</div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-start text-xs">
                  <th className="p-2 text-start font-medium">{t.common.name}</th>
                  <th className="p-2 text-start font-medium">{at.classLabel}</th>
                  <th className="p-2 text-center font-medium">{at.presentShort}</th>
                  <th className="p-2 text-center font-medium">{at.lateShort}</th>
                  <th className="p-2 text-center font-medium">{at.absentShort}</th>
                  <th className="p-2 text-center font-medium">{at.excusedShort}</th>
                  <th className="p-2 text-end font-medium">{at.rate}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.studentId} className="border-b last:border-0">
                    <td className="p-2">
                      <div className="font-medium">
                        {locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}
                      </div>
                      <div className="text-muted-foreground font-mono text-xs" dir="ltr">
                        {r.studentNo}
                      </div>
                    </td>
                    <td className="text-muted-foreground p-2 text-xs">{locale === "ar" ? r.classNameAr : r.className}</td>
                    <td className="p-2 text-center">{r.present}</td>
                    <td className="p-2 text-center">{r.late}</td>
                    <td className="p-2 text-center">{r.absent}</td>
                    <td className="p-2 text-center">{r.excused}</td>
                    <td className={`text-end font-semibold ${r.rate != null ? rateTone(r.rate) : "text-muted-foreground"}`}>
                      {r.rate != null ? `${r.rate}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// QR check-in code generator (attendance:mark)
// ---------------------------------------------------------------------------

export function QrCheckinPanel({ classes }: { classes: { id: string; name: string; nameAr: string }[] }) {
  const t = useT()
  const at = t.attendance
  const { locale } = useLocale()

  const [classId, setClassId] = useState(classes[0]?.id ?? "")
  const [qr, setQr] = useState<{ dataUrl: string; payload: string } | null>(null)
  const [loading, setLoading] = useState(false)

  async function generate() {
    if (!classId) return
    setLoading(true)
    try {
      const params = new URLSearchParams({ classRoomId: classId, date: toDateString(new Date()) })
      const data = await apiRequest<{ dataUrl: string; payload: string }>(
        `/api/v1/attendance/qr?${params.toString()}`
      )
      setQr(data)
    } catch (err) {
      if (err instanceof ApiError) toast.error(err.message)
      else toast.error(t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>{at.classLabel}</Label>
            <Select value={classId} onValueChange={(v) => { setClassId(v); setQr(null) }}>
              <SelectTrigger className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "ar" ? c.nameAr : c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={generate} disabled={loading || !classId}>
            <QrCode className="size-4" /> {loading ? t.common.loading : at.qrGenerate}
          </Button>
        </div>

        {qr ? (
          <div className="flex flex-col items-center gap-3 py-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr.dataUrl} alt={at.tabQr} className="rounded-lg border" width={280} height={280} />
            <p className="text-muted-foreground max-w-md text-center text-xs">{at.qrHint}</p>
          </div>
        ) : (
          <p className="text-muted-foreground py-8 text-center text-sm">{at.pickHint}</p>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// FUT-08 part 2 — attendance analytics (attendance:read; export with
// attendance:export). By class, weekday and month, compared with the previous
// period of the same length, frequent lateness and rising absences. All
// counting happens in the database; a class or student with no records shows
// "no data", never 0% or 100%.
// ---------------------------------------------------------------------------

interface AnalyticsPayload {
  period: { from: string; to: string }
  previousPeriod: { from: string; to: string }
  countedSessions: number
  previousSessions: number
  current: { counts: { records: number; present: number; late: number; absent: number; excused: number }; pct: number | null }
  previous: { counts: { records: number }; pct: number | null }
  deltaPct: number | null
  classes: { classRoomId: string; className: string; classNameAr: string; counts: { records: number; late: number; absent: number; excused: number }; pct: number | null }[]
  weekdays: { dayOfWeek: number; counts: { records: number; late: number; absent: number; excused: number }; pct: number | null }[]
  months: { month: string; counts: { records: number; late: number; absent: number; excused: number }; pct: number | null }[]
  frequentLateness: { studentId: string; fullName: string; fullNameAr: string | null; className: string; classNameAr: string; late: number }[]
  risingAbsences: { studentId: string; fullName: string; fullNameAr: string | null; className: string; classNameAr: string; currentAbsences: number; previousAbsences: number; delta: number }[]
}

export function AttendanceAnalyticsPanel({ classes, canExport }: { classes: { id: string; name: string; nameAr: string }[]; canExport: boolean }) {
  const t = useT()
  const at = t.attendanceAnalytics
  const base = t.attendance
  const { locale } = useLocale()

  const [today] = useState(() => Date.now())
  // Defaults in the browser's LOCAL time — toDateString, not toISOString,
  // which names the wrong day near midnight or in positive UTC offsets.
  const [from, setFrom] = useState(() => toDateString(new Date(today - 29 * 86_400_000)))
  const [to, setTo] = useState(() => toDateString(new Date(today)))
  const [classId, setClassId] = useState("all")
  const [data, setData] = useState<AnalyticsPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ from, to })
      if (classId !== "all") params.set("classRoomId", classId)
      const payload = await apiRequest<AnalyticsPayload>(`/api/v1/analytics/attendance?${params.toString()}`)
      setData(payload)
      setLoaded(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [from, to, classId, t.common.errorGeneric])

  const pctText = (p: number | null) => (p === null ? at.noData : `${p}%`)
  const pctTone = (p: number | null) => (p === null ? "text-muted-foreground" : p >= 90 ? "text-emerald-600" : p >= 75 ? "text-amber-600" : "text-destructive")
  const dayName = (d: number) => t.timetable[`days${d}` as keyof typeof t.timetable] as string

  return (
    <Card data-testid="attendance-analytics">
      <CardContent className="pt-6">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ana-from">{at.from}</Label>
            <Input id="ana-from" type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ana-to">{at.to}</Label>
            <Input id="ana-to" type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1.5">
            <Label>{base.classLabel}</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{base.allClasses}</SelectItem>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "ar" ? c.nameAr : c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={load} disabled={loading}>
            {loading ? t.common.loading : at.load}
          </Button>
          {canExport && (
            <Button
              variant="outline"
              disabled={!loaded}
              onClick={async () => {
                const params = new URLSearchParams({ from, to })
                if (classId !== "all") params.set("classRoomId", classId)
                try {
                  const res = await fetch(`/api/v1/analytics/attendance/export?${params.toString()}`)
                  if (!res.ok) throw new Error(await res.text())
                  const blob = await res.blob()
                  const a = document.createElement("a")
                  a.href = URL.createObjectURL(blob)
                  a.download = `attendance-${from}-to-${to}.csv`
                  a.click()
                  URL.revokeObjectURL(a.href)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
                }
              }}
            >
              {at.exportCsv}
            </Button>
          )}
        </div>

        {loading ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
        ) : !loaded || !data ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{at.pickHint}</div>
        ) : (
          <div className="space-y-6">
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
                    <th className="p-2 text-center font-medium">{base.excusedShort}</th>
                    <th className="p-2 text-end font-medium">{at.rate}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.classes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-muted-foreground p-4 text-center text-sm">{at.noData}</td>
                    </tr>
                  ) : (
                    data.classes.map((c) => (
                      <tr key={c.classRoomId} className="border-b last:border-0">
                        <td className="p-2">{locale === "ar" ? c.classNameAr : c.className}</td>
                        <td className="p-2 text-center">{c.counts.records}</td>
                        <td className="p-2 text-center">{c.counts.late}</td>
                        <td className="p-2 text-center">{c.counts.absent}</td>
                        <td className="p-2 text-center">{c.counts.excused}</td>
                        <td className={`text-end font-semibold ${pctTone(c.pct)}`} dir="ltr">{pctText(c.pct)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold">{at.byWeekday}</h3>
                {data.weekdays.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.noData}</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {data.weekdays.map((w) => (
                      <li key={w.dayOfWeek} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                        <span>{dayName(w.dayOfWeek)}</span>
                        <span className="flex items-center gap-2">
                          <span className="text-muted-foreground text-xs" dir="ltr">{w.counts.records}</span>
                          <b className={pctTone(w.pct)} dir="ltr">{pctText(w.pct)}</b>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">{at.byMonth}</h3>
                {data.months.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.noData}</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {data.months.map((m) => (
                      <li key={m.month} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                        <span dir="ltr">{m.month}</span>
                        <span className="flex items-center gap-2">
                          <span className="text-muted-foreground text-xs" dir="ltr">{m.counts.records}</span>
                          <b className={pctTone(m.pct)} dir="ltr">{pctText(m.pct)}</b>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold">{at.frequentLateness}</h3>
                {data.frequentLateness.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.noneFound}</p>
                ) : (
                  <ul className="space-y-1 text-sm" data-testid="frequent-lateness">
                    {data.frequentLateness.map((r) => (
                      <li key={r.studentId} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                        <span>
                          {locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}
                          <span className="text-muted-foreground ms-1 text-xs">{locale === "ar" ? r.classNameAr : r.className}</span>
                        </span>
                        <Badge variant="warning" dir="ltr">{r.late}×</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">{at.risingAbsences}</h3>
                {data.previousSessions === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.previousNone}</p>
                ) : data.risingAbsences.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{at.noneFound}</p>
                ) : (
                  <ul className="space-y-1 text-sm" data-testid="rising-absences">
                    {data.risingAbsences.map((r) => (
                      <li key={r.studentId} className="flex items-center justify-between gap-2 border-b pb-1 last:border-0">
                        <span>
                          {locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}
                          <span className="text-muted-foreground ms-1 text-xs">{locale === "ar" ? r.classNameAr : r.className}</span>
                        </span>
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
