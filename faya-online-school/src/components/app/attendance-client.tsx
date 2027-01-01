"use client"

import { useCallback, useEffect, useState } from "react"
import { ClipboardCheck, CheckCircle2, XCircle, Clock, FileQuestion } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { AbsenceApprovalPanel, AttendanceAnalyticsPanel, MonthlySummaryPanel, QrCheckinPanel } from "@/components/app/attendance-panels"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { cn, toDateString } from "@/lib/utils"

interface ClassOption {
  id: string
  name: string
  nameAr: string
}
interface RosterRow {
  id: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
}
interface RecordRow {
  studentId: string
  status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"
  note: string
}

type Status = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"

const STATUS_STYLES: Record<Status, string> = {
  PRESENT: "bg-emerald-600 text-white",
  ABSENT: "bg-destructive text-white",
  LATE: "bg-amber-500 text-white",
  EXCUSED: "bg-sky-600 text-white",
}

export function AttendanceClient({
  classes,
  canMark,
  canApprove,
  canExport,
  initialClassId,
}: {
  classes: ClassOption[]
  canMark: boolean
  canApprove: boolean
  canExport: boolean
  initialClassId?: string
}) {
  const t = useT()
  const a = t.attendance
  const { locale } = useLocale()

  const [classId, setClassId] = useState(initialClassId ?? classes[0]?.id ?? "")
  const [date, setDate] = useState(toDateString(new Date()))
  const [roster, setRoster] = useState<RosterRow[]>([])
  const [marks, setMarks] = useState<Record<string, Status>>({})
  const [existing, setExisting] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!classId || !date) return
    setLoading(true)
    try {
      const data = await apiRequest<{ session: { records: RecordRow[] } | null; roster: RosterRow[] }>(
        `/api/v1/attendance/sessions?classRoomId=${classId}&date=${date}`
      )
      setRoster(data.roster)
      setExisting(!!data.session)
      const m: Record<string, Status> = {}
      for (const r of data.session?.records ?? []) m[r.studentId] = r.status
      if (data.session) setMarks(m)
      else setMarks({})
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [classId, date, t])

  useEffect(() => {
    load()
  }, [load])

  const [notices, setNotices] = useState<{ told: number; notReached: number } | null>(null)
  const [retrying, setRetrying] = useState(false)

  async function save() {
    setSaving(true)
    try {
      const records = roster.map((r) => ({ studentId: r.id, status: marks[r.id] ?? "PRESENT" }))
      await apiRequest("/api/v1/attendance/sessions", {
        method: "POST",
        body: JSON.stringify({ classRoomId: classId, date, records }),
      })
      toast.success(a.saved)
      // L2.5: the save returns before the messages are sent — ask for the
      // counts afterwards.
      setTimeout(() => void refreshNotices(), 1500)
      setExisting(true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function refreshNotices() {
    try {
      const res = await apiRequest<{ notices: { told: number; notReached: number } }>(`/api/v1/attendance/absence-notices?date=${date}&classRoomId=${classId}`)
      const { told, notReached } = res.notices
      if (told > 0 || notReached > 0) {
        setNotices({ told, notReached })
      } else {
        setNotices(null)
      }
    } catch {
      // the counts are secondary
    }
  }

  async function retryNotices() {
    setRetrying(true)
    try {
      const res = await apiRequest<{ notices: { told: number; notReached: number } }>("/api/v1/attendance/absence-notices", {
        method: "POST",
        body: JSON.stringify({ date, classRoomId: classId }),
      })
      setNotices({ told: res.notices.told, notReached: res.notices.notReached })
      toast.success(t.absenceMessages.retryDone.replace("{told}", String(res.notices.told)).replace("{notReached}", String(res.notices.notReached)))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setRetrying(false)
    }
  }

  function markAll(status: Status) {
    const m: Record<string, Status> = {}
    for (const r of roster) m[r.id] = status
    setMarks(m)
  }

  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } as Record<Status, number>
  for (const r of roster) counts[marks[r.id] ?? "PRESENT"] += 1

  return (
    <div>
      <PageHeader title={a.title} subtitle={a.subtitle} />

      <Tabs defaultValue="daily">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="daily">{a.tabDaily}</TabsTrigger>
          {canApprove && <TabsTrigger value="absences">{a.tabAbsences}</TabsTrigger>}
          <TabsTrigger value="summary">{a.tabSummary}</TabsTrigger>
          <TabsTrigger value="analytics">{a.tabAnalytics}</TabsTrigger>
          {canMark && <TabsTrigger value="qr">{a.tabQr}</TabsTrigger>}
        </TabsList>

        <TabsContent value="daily">
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 border-b pb-4">
            <div className="space-y-1.5">
              <Label>{a.classLabel}</Label>
              <Select value={classId} onValueChange={setClassId}>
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
            <div className="space-y-1.5">
              <Label>{a.dateLabel}</Label>
              <Input type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
            </div>
            {existing && (
              <Badge variant="info" className="mb-0.5">
                {a.summaryFor}: {counts.PRESENT} ✓ · {counts.ABSENT} ✗ · {counts.LATE} ⏱ · {counts.EXCUSED}
              </Badge>
            )}
            <div className="ms-auto flex gap-2">
              {canMark && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => markAll("PRESENT")}>
                    <CheckCircle2 className="size-3.5" /> {a.present}
                  </Button>
                  {notices && (
                    <div className="flex items-center gap-2 text-sm" data-testid="absence-outcome">
                      <span>{t.absenceMessages.savedToday.replace("{told}", String(notices.told)).replace("{notReached}", String(notices.notReached))}</span>
                      <Button size="sm" variant="outline" onClick={() => void retryNotices()} disabled={retrying} data-testid="absence-retry">
                        {t.absenceMessages.tryAgain}
                      </Button>
                    </div>
                  )}
                  <Button onClick={save} disabled={saving || roster.length === 0}>
                    <ClipboardCheck className="size-4" />
                    {saving ? t.common.saving : a.save}
                  </Button>
                </>
              )}
            </div>
          </div>

          {loading ? (
            <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
          ) : roster.length === 0 ? (
            <div className="text-muted-foreground py-10 text-center text-sm">{a.noStudents}</div>
          ) : (
            <div className="space-y-1.5">
              {!canMark && (
                <p className="text-muted-foreground bg-muted rounded-md px-3 py-2 text-xs">{a.pickHint}</p>
              )}
              {roster.map((student, idx) => {
                const current = marks[student.id]
                return (
                  <div key={student.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="text-muted-foreground w-5 text-xs">{idx + 1}</span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">
                          {locale === "ar" && student.fullNameAr ? student.fullNameAr : student.fullName}
                        </div>
                        <div className="text-muted-foreground font-mono text-xs" dir="ltr">
                          {student.studentNo}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {(["PRESENT", "ABSENT", "LATE", "EXCUSED"] as Status[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          disabled={!canMark}
                          onClick={() => setMarks({ ...marks, [student.id]: s })}
                          className={cn(
                            "flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors",
                            current === s ? STATUS_STYLES[s] : "hover:bg-accent border-input text-muted-foreground"
                          )}
                        >
                          {s === "PRESENT" && <CheckCircle2 className="size-3.5" />}
                          {s === "ABSENT" && <XCircle className="size-3.5" />}
                          {s === "LATE" && <Clock className="size-3.5" />}
                          {s === "EXCUSED" && <FileQuestion className="size-3.5" />}
                          {a[s.toLowerCase() as keyof typeof a]}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>

        {canApprove && (
          <TabsContent value="absences">
            <AbsenceApprovalPanel />
          </TabsContent>
        )}

        <TabsContent value="analytics">
          <AttendanceAnalyticsPanel classes={classes} canExport={canExport} />
        </TabsContent>

        <TabsContent value="summary">
          <MonthlySummaryPanel classes={classes} />
        </TabsContent>

        {canMark && (
          <TabsContent value="qr">
            <QrCheckinPanel classes={classes} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
