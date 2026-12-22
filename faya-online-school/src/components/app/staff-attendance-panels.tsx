"use client"

import { useCallback, useEffect, useState } from "react"
import { CalendarCheck, Palmtree, Plus, CheckCircle2, XCircle } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { cn, toDateString } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Staff daily attendance (hr:read / hr:manage)
// ---------------------------------------------------------------------------

type StaffStatus = "PRESENT" | "ABSENT" | "LATE" | "LEAVE" | "REMOTE"

interface StaffAttendanceRow {
  employeeId: string
  employeeNo: string
  fullName: string
  fullNameAr: string | null
  position: string
  isTeacher: boolean
  department: { name: string; nameAr: string } | null
  record: { status: string; checkInAt: string | null; checkOutAt: string | null; note: string | null } | null
}

const STATUS_STYLES: Record<StaffStatus, string> = {
  PRESENT: "bg-emerald-600 text-white",
  ABSENT: "bg-destructive text-white",
  LATE: "bg-amber-500 text-white",
  LEAVE: "bg-sky-600 text-white",
  REMOTE: "bg-violet-600 text-white",
}

interface Draft {
  status: StaffStatus | ""
  checkIn: string
  checkOut: string
  note: string
}

export function StaffAttendancePanel({ canManage }: { canManage: boolean }) {
  const t = useT()
  const sa = t.staffAttendance
  const { locale } = useLocale()

  const [date, setDate] = useState(toDateString(new Date()))
  const [rows, setRows] = useState<StaffAttendanceRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: StaffAttendanceRow[] }>(`/api/v1/staff-attendance?date=${date}`)
      setRows(data.items)
      const d: Record<string, Draft> = {}
      for (const r of data.items) {
        d[r.employeeId] = {
          status: (r.record?.status as StaffStatus) ?? "",
          checkIn: r.record?.checkInAt ? r.record.checkInAt.slice(11, 16) : "",
          checkOut: r.record?.checkOutAt ? r.record.checkOutAt.slice(11, 16) : "",
          note: r.record?.note ?? "",
        }
      }
      setDrafts(d)
      setLoaded(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [date, t.common.errorGeneric])

  async function save() {
    setSaving(true)
    try {
      const records = rows.map((r) => {
        const d = drafts[r.employeeId]
        return {
          employeeId: r.employeeId,
          status: d?.status || "PRESENT",
          checkInAt: d?.checkIn || "",
          checkOutAt: d?.checkOut || "",
          note: d?.note || "",
        }
      })
      await apiRequest("/api/v1/staff-attendance", {
        method: "POST",
        body: JSON.stringify({ date, records }),
      })
      toast.success(sa.saved)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function setDraft(employeeId: string, patch: Partial<Draft>) {
    const base: Draft = drafts[employeeId] ?? { status: "", checkIn: "", checkOut: "", note: "" }
    setDrafts((d) => ({ ...d, [employeeId]: { ...base, ...patch } }))
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex flex-wrap items-end gap-3 border-b pb-4">
          <div className="space-y-1.5">
            <Label htmlFor="staffDate">{sa.dateLabel}</Label>
            <Input id="staffDate" type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
          </div>
          <Button onClick={load} disabled={loading}>
            <CalendarCheck className="size-4" /> {loading ? t.common.loading : sa.load}
          </Button>
          {canManage && (
            <Button onClick={save} disabled={saving || rows.length === 0} className="ms-auto">
              {saving ? t.common.saving : sa.save}
            </Button>
          )}
        </div>

        {loading ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
        ) : !loaded ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{sa.dateLabel}: —</div>
        ) : rows.length === 0 ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{t.common.noResults}</div>
        ) : (
          <div className="space-y-1.5 pt-4">
            {rows.map((r) => {
              const d = drafts[r.employeeId]
              return (
                <div key={r.employeeId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">
                        {locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}
                      </span>
                      {r.isTeacher && <Badge variant="info">{t.staff.isTeacher}</Badge>}
                    </div>
                    <div className="text-muted-foreground font-mono text-[10px]" dir="ltr">
                      {r.employeeNo} · {r.position}
                    </div>
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {(["PRESENT", "ABSENT", "LATE", "LEAVE", "REMOTE"] as StaffStatus[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setDraft(r.employeeId, { status: s })}
                          className={cn(
                            "flex h-8 items-center rounded-md border px-2.5 text-xs font-medium transition-colors",
                            d?.status === s ? STATUS_STYLES[s] : "hover:bg-accent border-input text-muted-foreground"
                          )}
                        >
                          {sa[s.charAt(0) + s.slice(1).toLowerCase() as keyof typeof sa]}
                        </button>
                      ))}
                      <Input
                        type="time"
                        dir="ltr"
                        aria-label={sa.checkIn}
                        placeholder={sa.checkIn}
                        value={d?.checkIn ?? ""}
                        onChange={(e) => setDraft(r.employeeId, { checkIn: e.target.value })}
                        className="h-8 w-24 text-xs"
                      />
                      <Input
                        type="time"
                        dir="ltr"
                        aria-label={sa.checkOut}
                        placeholder={sa.checkOut}
                        value={d?.checkOut ?? ""}
                        onChange={(e) => setDraft(r.employeeId, { checkOut: e.target.value })}
                        className="h-8 w-24 text-xs"
                      />
                    </div>
                  ) : (
                    d?.status && <Badge variant="secondary">{sa[d.status.charAt(0) + d.status.slice(1).toLowerCase() as keyof typeof sa]}</Badge>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Leave requests: apply (own), list, approve/reject (hr:manage)
// ---------------------------------------------------------------------------

interface LeaveRow {
  id: string
  type: string
  startDate: string
  endDate: string
  reason: string | null
  status: string
  employee: { id: string; fullName: string; fullNameAr: string | null; employeeNo: string; position: string }
}

const LEAVE_TYPES = ["ANNUAL", "SICK", "UNPAID", "MATERNITY", "EMERGENCY"] as const

export function LeaveRequestsPanel() {
  const t = useT()
  const sa = t.staffAttendance
  const { locale } = useLocale()

  const [rows, setRows] = useState<LeaveRow[]>([])
  const [canApprove, setCanApprove] = useState(false)
  const [statusFilter, setStatusFilter] = useState("")
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [acting, setActing] = useState<string | null>(null)
  const [form, setForm] = useState({ type: "ANNUAL", startDate: "", endDate: "", reason: "" })

  const typeLabel = (v: string) => {
    const map: Record<string, keyof typeof sa> = {
      ANNUAL: "tAnnual",
      SICK: "tSick",
      UNPAID: "tUnpaid",
      MATERNITY: "tMaternity",
      EMERGENCY: "tEmergency",
    }
    return sa[map[v] ?? "tAnnual"]
  }
  const statusLabel = (v: string) =>
    v === "PENDING" ? sa.stPending : v === "APPROVED" ? sa.stApproved : sa.stRejected

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set("status", statusFilter)
      const data = await apiRequest<{ items: LeaveRow[]; canApprove: boolean }>(
        `/api/v1/leave-requests?${params.toString()}`
      )
      setRows(data.items)
      setCanApprove(data.canApprove)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [statusFilter, t.common.errorGeneric])

  useEffect(() => {
    load()
  }, [load])

  async function apply(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/leave-requests", { method: "POST", body: JSON.stringify(form) })
      toast.success(sa.requested)
      setOpen(false)
      setForm({ type: "ANNUAL", startDate: "", endDate: "", reason: "" })
      load()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function decide(id: string, status: "APPROVED" | "REJECTED") {
    setActing(id)
    try {
      await apiRequest(`/api/v1/leave-requests/${id}`, { method: "PATCH", body: JSON.stringify({ status }) })
      toast.success(sa.decided)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setActing(null)
    }
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Select value={statusFilter || "all"} onValueChange={(v) => setStatusFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.common.all}</SelectItem>
              <SelectItem value="PENDING">{sa.stPending}</SelectItem>
              <SelectItem value="APPROVED">{sa.stApproved}</SelectItem>
              <SelectItem value="REJECTED">{sa.stRejected}</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" className="ms-auto" onClick={() => setOpen(true)}>
            <Plus className="size-3.5" /> {sa.apply}
          </Button>
        </div>

        {loading ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{t.common.loading}</div>
        ) : rows.length === 0 ? (
          <div className="text-muted-foreground py-8 text-center text-sm">{sa.empty}</div>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Palmtree className="text-muted-foreground size-3.5" />
                    <span className="text-sm font-medium">
                      {locale === "ar" && r.employee.fullNameAr ? r.employee.fullNameAr : r.employee.fullName}
                    </span>
                    <Badge variant="outline">{typeLabel(r.type)}</Badge>
                    <Badge
                      variant={r.status === "APPROVED" ? "success" : r.status === "REJECTED" ? "destructive" : "warning"}
                    >
                      {statusLabel(r.status)}
                    </Badge>
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-xs" dir="ltr">
                    {r.startDate.slice(0, 10)} → {r.endDate.slice(0, 10)}
                    {r.reason ? ` · ${r.reason}` : ""}
                  </div>
                </div>
                {canApprove && r.status === "PENDING" && (
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={acting === r.id} onClick={() => decide(r.id, "APPROVED")}>
                      <CheckCircle2 className="size-3.5 text-emerald-600" /> {sa.approve}
                    </Button>
                    <Button size="sm" variant="outline" disabled={acting === r.id} onClick={() => decide(r.id, "REJECTED")}>
                      <XCircle className="text-destructive size-3.5" /> {sa.reject}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{sa.apply}</DialogTitle>
            </DialogHeader>
            <form onSubmit={apply} className="grid gap-3">
              <div className="space-y-1.5">
                <Label>{sa.type}</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAVE_TYPES.map((lt) => (
                      <SelectItem key={lt} value={lt}>
                        {typeLabel(lt)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="leaveFrom">{sa.startDate}</Label>
                  <Input id="leaveFrom" type="date" dir="ltr" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="leaveTo">{sa.endDate}</Label>
                  <Input id="leaveTo" type="date" dir="ltr" required value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="leaveReason">
                  {sa.reason} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
                </Label>
                <Textarea id="leaveReason" rows={2} maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  {t.common.cancel}
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? t.common.saving : t.common.save}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
