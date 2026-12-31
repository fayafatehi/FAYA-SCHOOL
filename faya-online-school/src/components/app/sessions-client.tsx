"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"
import { newJitsiRoomUrl } from "@/lib/live"

export interface CourseOption {
  id: string
  title: string
  titleAr: string | null
  teacherName: string | null
}

interface SessionItem {
  id: string
  title: string
  titleAr: string | null
  provider: string
  joinUrl: string
  scheduledAt: string
  durationMin: number
  status: string
  notes: string | null
  course: { id: string; title: string; titleAr: string | null }
}

const PROVIDERS = ["ZOOM", "TEAMS", "MEET", "JITSI", "OTHER"] as const

/** ISO string → datetime-local input value (YYYY-MM-DDTHHMM, local time). */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function statusVariant(status: string): "success" | "info" | "secondary" | "destructive" {
  if (status === "LIVE") return "success"
  if (status === "SCHEDULED") return "info"
  if (status === "ENDED") return "secondary"
  return "destructive"
}

/** Phase 8 admin: live video sessions (Zoom / Teams / Meet / Jitsi). */
export function SessionsClient({ canManage, courses }: { canManage: boolean; courses: CourseOption[] }) {
  const t = useT()
  const ls = t.liveSessions
  const { locale } = useLocale()
  const confirm = useConfirm()

  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [courseFilter, setCourseFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; session?: SessionItem } | null>(null)
  const [form, setForm] = useState({
    courseId: "",
    title: "",
    titleAr: "",
    provider: "JITSI",
    joinUrl: "",
    scheduledAt: "",
    durationMin: 45,
    notes: "",
    status: "SCHEDULED",
  })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ pageSize: "50" })
      if (courseFilter !== "all") params.set("courseId", courseFilter)
      if (statusFilter !== "all") params.set("status", statusFilter)
      const data = await apiRequest<{ items: SessionItem[] }>(`/api/v1/sessions?${params.toString()}`)
      setSessions(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [courseFilter, statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  const courseLabel = (id: string) => {
    const c = courses.find((x) => x.id === id)
    if (c) return locale === "ar" && c.titleAr ? c.titleAr : c.title
    return "—"
  }
  const sessionTitle = (s: SessionItem) => (locale === "ar" && s.titleAr ? s.titleAr : s.title)

  const openCreate = () => {
    setForm({
      courseId: courses[0]?.id ?? "",
      title: "",
      titleAr: "",
      provider: "JITSI",
      joinUrl: "",
      scheduledAt: toLocalInput(new Date().toISOString()),
      durationMin: 45,
      notes: "",
      status: "SCHEDULED",
    })
    setDialog({ mode: "create" })
  }

  const openEdit = (s: SessionItem) => {
    setForm({
      courseId: s.course.id,
      title: s.title,
      titleAr: s.titleAr ?? "",
      provider: s.provider,
      joinUrl: s.joinUrl,
      scheduledAt: toLocalInput(s.scheduledAt),
      durationMin: s.durationMin,
      notes: s.notes ?? "",
      status: s.status,
    })
    setDialog({ mode: "edit", session: s })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      courseId: form.courseId,
      title: form.title,
      titleAr: form.titleAr || undefined,
      provider: form.provider,
      joinUrl: form.joinUrl || undefined,
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
      durationMin: form.durationMin,
      notes: form.notes || undefined,
      status: dialog.mode === "edit" ? form.status : undefined,
    }
    try {
      if (dialog.mode === "create") {
        const created = await apiRequest<{ id: string; recordingConsent?: { yes: number; missing: number } }>("/api/v1/sessions", { method: "POST", body: JSON.stringify(payload) })
        // K2: the teacher sees how many students have no recording consent.
        if (created.recordingConsent) {
          toast.success(`${t.common.saved} — ${t.consents.recordingCounts.replace("{yes}", String(created.recordingConsent.yes)).replace("{missing}", String(created.recordingConsent.missing))}`)
        } else {
          toast.success(t.common.saved)
        }
      } else if (dialog.session) {
        await apiRequest(`/api/v1/sessions/${dialog.session.id}`, { method: "PATCH", body: JSON.stringify(payload) })
        toast.success(t.common.saved)
      }
      setDialog(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (s: SessionItem) => {
    confirm.confirm({
      title: sessionTitle(s),
      description: t.common.confirmDelete,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/sessions/${s.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const join = (s: SessionItem) => {
    window.open(s.joinUrl, "_blank", "noopener,noreferrer")
  }

  const copyLink = async (s: SessionItem) => {
    try {
      await navigator.clipboard.writeText(s.joinUrl)
      toast.success(ls.copied)
    } catch {
      toast.error(t.common.errorGeneric)
    }
  }

  return (
    <div className="space-y-6" data-testid="admin-sessions">
      <PageHeader title={ls.title} subtitle={ls.description} />

      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label>{ls.course}</Label>
            <Select value={courseFilter} onValueChange={setCourseFilter}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                {courses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{locale === "ar" && c.titleAr ? c.titleAr : c.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>{t.common.status}</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                <SelectItem value="SCHEDULED">{ls.statusScheduled}</SelectItem>
                <SelectItem value="LIVE">{ls.statusLive}</SelectItem>
                <SelectItem value="ENDED">{ls.statusEnded}</SelectItem>
                <SelectItem value="CANCELLED">{ls.statusCancelled}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {canManage && <Button onClick={openCreate}>+ {ls.newSession}</Button>}
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : sessions.length === 0 ? (
        <p className="text-muted-foreground text-sm">{ls.noSessions}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{ls.title}</TableHead>
              <TableHead>{ls.course}</TableHead>
              <TableHead>{ls.provider}</TableHead>
              <TableHead>{ls.scheduledAt}</TableHead>
              <TableHead>{ls.duration}</TableHead>
              <TableHead>{t.common.status}</TableHead>
              <TableHead className="text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="max-w-48 truncate font-medium">{sessionTitle(s)}</TableCell>
                <TableCell className="max-w-48 truncate">{courseLabel(s.course.id)}</TableCell>
                <TableCell><Badge variant="secondary">{s.provider}</Badge></TableCell>
                <TableCell><span dir="ltr">{formatDateTime(s.scheduledAt, locale)}</span></TableCell>
                <TableCell><span dir="ltr">{s.durationMin}</span></TableCell>
                <TableCell><Badge variant={statusVariant(s.status)}>{statusLabel(ls, s.status)}</Badge></TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button size="sm" onClick={() => join(s)}>{ls.join}</Button>
                    <Button size="sm" variant="outline" onClick={() => copyLink(s)}>{ls.copyLink}</Button>
                    {canManage && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(s)}>{t.common.edit}</Button>
                        <Button size="sm" variant="destructive" onClick={() => remove(s)}>{t.common.delete}</Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? ls.newSession : ls.editSession}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{ls.course}</Label>
              <Select value={form.courseId} onValueChange={(v) => setForm({ ...form, courseId: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {courses.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{locale === "ar" && c.titleAr ? c.titleAr : c.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{ls.title}</Label>
                <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{ls.title} (AR)</Label>
                <Input dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{ls.provider}</Label>
                <Select value={form.provider} onValueChange={(v) => setForm({ ...form, provider: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PROVIDERS.map((p) => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>{ls.scheduledAt}</Label>
                <Input
                  type="datetime-local"
                  dir="ltr"
                  value={form.scheduledAt}
                  onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{ls.joinUrl}</Label>
              <div className="flex gap-2">
                <Input dir="ltr" value={form.joinUrl} onChange={(e) => setForm({ ...form, joinUrl: e.target.value })} />
                {form.provider === "JITSI" && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setForm({ ...form, joinUrl: newJitsiRoomUrl() })}
                  >
                    {ls.generateJitsi}
                  </Button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{ls.duration}</Label>
                <Input
                  type="number"
                  min={15}
                  max={240}
                  value={form.durationMin}
                  onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{t.common.status}</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SCHEDULED">{ls.statusScheduled}</SelectItem>
                    <SelectItem value="LIVE">{ls.statusLive}</SelectItem>
                    <SelectItem value="ENDED">{ls.statusEnded}</SelectItem>
                    <SelectItem value="CANCELLED">{ls.statusCancelled}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{ls.notes}</Label>
              <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.title || !form.courseId || !form.scheduledAt}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

function statusLabel(ls: ReturnType<typeof useT>["liveSessions"], status: string): string {
  if (status === "LIVE") return ls.statusLive
  if (status === "ENDED") return ls.statusEnded
  if (status === "CANCELLED") return ls.statusCancelled
  return ls.statusScheduled
}
