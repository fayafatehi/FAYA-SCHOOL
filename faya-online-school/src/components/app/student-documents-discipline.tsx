"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Paperclip, Plus, ShieldCheck, ShieldX, Download, Trash2, FileText } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useConfirm } from "@/components/app/confirm"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Documents panel: upload (documents:manage), verify/reject, download
// ---------------------------------------------------------------------------

interface DocRow {
  id: string
  type: string
  title: string
  fileMime: string | null
  fileSize: number | null
  notes: string | null
  verifyStatus: string
  verifiedAt: string | null
  createdAt: string
}

const DOC_TYPES = ["BIRTH_CERT", "ID_CARD", "PHOTO", "PREV_REPORT", "VACCINATION", "TRANSFER_CERT", "OTHER"] as const

function docTypeLabel(t: ReturnType<typeof useT>, type: string) {
  const d = t.documents
  const map: Record<string, keyof typeof d> = {
    BIRTH_CERT: "tBirthCert",
    ID_CARD: "tIdCard",
    PHOTO: "tPhoto",
    PREV_REPORT: "tPrevReport",
    VACCINATION: "tVaccination",
    TRANSFER_CERT: "tTransferCert",
    OTHER: "tOther",
  }
  return d[map[type] ?? "tOther"]
}

function fmtSize(bytes: number | null): string {
  if (bytes == null) return ""
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function DocumentsPanel({ studentId, canManage }: { studentId: string; canManage: boolean }) {
  const t = useT()
  const d = t.documents
  const { locale } = useLocale()
  const router = useRouter()

  const [rows, setRows] = useState<DocRow[] | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [type, setType] = useState<string>("OTHER")
  const [title, setTitle] = useState("")
  const [notes, setNotes] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const { confirm, confirmDialog } = useConfirm()

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ items: DocRow[] }>(`/api/v1/students/${studentId}/documents`)
      setRows(data.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      setRows([])
    }
  }, [studentId, t.common.errorGeneric])

  useEffect(() => {
    load()
  }, [load])

  async function upload(e: React.FormEvent) {
    e.preventDefault()
    if (!file) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append("file", file)
      form.append("type", type)
      form.append("title", title)
      if (notes) form.append("notes", notes)
      const res = await fetch(`/api/v1/students/${studentId}/documents`, { method: "POST", body: form })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? t.common.errorGeneric)
      toast.success(t.students.uploaded)
      setUploadOpen(false)
      setTitle("")
      setNotes("")
      setFile(null)
      setType("OTHER")
      load()
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setUploading(false)
    }
  }

  async function decide(id: string, decision: "verify" | "reject") {
    try {
      await apiRequest(`/api/v1/documents/${id}?decision=${decision}`, { method: "PATCH", body: JSON.stringify({}) })
      toast.success(decision === "verify" ? d.verifiedBy : d.rejected)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  function askDelete(doc: DocRow) {
    confirm({
      title: `${t.common.delete}: ${doc.title}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/documents/${doc.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          load()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  const verifyVariant = (s: string): "success" | "destructive" | "warning" =>
    s === "VERIFIED" ? "success" : s === "REJECTED" ? "destructive" : "warning"
  const verifyLabel = (s: string) => (s === "VERIFIED" ? d.verifiedBy : s === "REJECTED" ? d.rejected : t.students.pending)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between text-base">
          <span className="flex items-center gap-2">
            <Paperclip className="text-muted-foreground size-4" /> {d.title}
          </span>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
              <Plus className="size-3.5" /> {d.upload}
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows === null ? (
          <div className="text-muted-foreground py-3 text-center text-sm">{t.common.loading}</div>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{d.empty}</p>
        ) : (
          rows.map((doc) => (
            <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{doc.title}</span>
                  <Badge variant={verifyVariant(doc.verifyStatus)}>{verifyLabel(doc.verifyStatus)}</Badge>
                </div>
                <div className="text-muted-foreground mt-0.5 text-xs">
                  {docTypeLabel(t, doc.type)}
                  {doc.fileSize ? ` · ${fmtSize(doc.fileSize)}` : ""} · {formatDate(doc.createdAt, locale)}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button asChild size="icon" variant="ghost" className="size-7" aria-label={d.download}>
                  <a href={`/api/v1/documents/${doc.id}/file`} download>
                    <Download className="size-3.5" />
                  </a>
                </Button>
                {canManage && (
                  <>
                    {doc.verifyStatus !== "VERIFIED" && (
                      <Button size="icon" variant="ghost" className="text-emerald-600 size-7" onClick={() => decide(doc.id, "verify")} aria-label={d.verify}>
                        <ShieldCheck className="size-3.5" />
                      </Button>
                    )}
                    {doc.verifyStatus !== "REJECTED" && (
                      <Button size="icon" variant="ghost" className="text-amber-600 size-7" onClick={() => decide(doc.id, "reject")} aria-label={d.reject}>
                        <ShieldX className="size-3.5" />
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" className="text-destructive size-7" onClick={() => askDelete(doc)} aria-label={t.common.delete}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </CardContent>

      <Dialog open={uploadOpen} onOpenChange={(o) => !o && setUploadOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{d.upload}</DialogTitle>
          </DialogHeader>
          <form onSubmit={upload} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{d.docType}</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DOC_TYPES.map((dt) => (
                    <SelectItem key={dt} value={dt}>
                      {docTypeLabel(t, dt)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="docTitle">{d.titleField}</Label>
              <Input id="docTitle" required minLength={2} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="docFile">{d.file}</Label>
              <Input
                id="docFile"
                type="file"
                required
                accept="application/pdf,image/png,image/jpeg,image/webp,text/plain"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="file:mr-2"
              />
              <p className="text-muted-foreground text-[11px]">{d.fileHint}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="docNotes">
                {t.common.notes} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Textarea id="docNotes" rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={uploading || !file}>
                <FileText className="size-4" /> {uploading ? t.common.saving : d.upload}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Discipline panel: report incident (discipline:manage), history list
// ---------------------------------------------------------------------------

interface DisciplineRow {
  id: string
  date: string
  severity: string
  category: string
  description: string
  action: string | null
  parentNotified: boolean
}

const SEVERITIES = ["MINOR", "MODERATE", "SEVERE"] as const
const CATEGORIES = ["DISRUPTION", "UNIFORM", "ABSENCE", "FIGHTING", "LATE", "ACADEMIC", "OTHER"] as const

function sevLabel(t: ReturnType<typeof useT>, s: string) {
  const d = t.discipline
  const map: Record<string, keyof typeof d> = { MINOR: "sevMinor", MODERATE: "sevModerate", SEVERE: "sevSevere" }
  return d[map[s] ?? "sevMinor"]
}
function catLabel(t: ReturnType<typeof useT>, c: string) {
  const d = t.discipline
  const map: Record<string, keyof typeof d> = {
    DISRUPTION: "catDisruption",
    UNIFORM: "catUniform",
    ABSENCE: "catAbsence",
    FIGHTING: "catFighting",
    LATE: "catLate",
    ACADEMIC: "catAcademic",
    OTHER: "catOther",
  }
  return d[map[c] ?? "catOther"]
}
function sevVariant(s: string): "destructive" | "warning" | "secondary" {
  return s === "SEVERE" ? "destructive" : s === "MODERATE" ? "warning" : "secondary"
}

export function DisciplinePanel({ studentId, canManage }: { studentId: string; canManage: boolean }) {
  const t = useT()
  const d = t.discipline
  const { locale } = useLocale()
  const router = useRouter()

  const [rows, setRows] = useState<DisciplineRow[] | null>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    severity: "MINOR",
    category: "OTHER",
    description: "",
    action: "",
    parentNotified: false,
  })
  const { confirm, confirmDialog } = useConfirm()

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ items: DisciplineRow[] }>(`/api/v1/students/${studentId}/discipline`)
      setRows(data.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      setRows([])
    }
  }, [studentId, t.common.errorGeneric])

  useEffect(() => {
    load()
  }, [load])

  async function report(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/discipline`, { method: "POST", body: JSON.stringify(form) })
      toast.success(t.students.incidentReported)
      setOpen(false)
      setForm({ date: new Date().toISOString().slice(0, 10), severity: "MINOR", category: "OTHER", description: "", action: "", parentNotified: false })
      load()
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function askDelete(row: DisciplineRow) {
    confirm({
      title: `${t.common.delete}: ${catLabel(t, row.category)}`,
      description: row.description,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/discipline/${row.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          load()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between text-base">
          <span className="flex items-center gap-2">
            <ShieldX className="text-muted-foreground size-4" /> {d.title}
          </span>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
              <Plus className="size-3.5" /> {d.report}
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows === null ? (
          <div className="text-muted-foreground py-3 text-center text-sm">{t.common.loading}</div>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{d.noRecords}</p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="rounded-lg border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={sevVariant(r.severity)}>{sevLabel(t, r.severity)}</Badge>
                  <span className="font-medium">{catLabel(t, r.category)}</span>
                  {r.parentNotified && <Badge variant="outline">{t.students.parentNotifiedFlag}</Badge>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground text-xs">{formatDate(r.date, locale)}</span>
                  {canManage && (
                    <Button size="icon" variant="ghost" className="text-destructive size-7" onClick={() => askDelete(r)} aria-label={t.common.delete}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-muted-foreground mt-1 text-xs">{r.description}</p>
              {r.action && <p className="mt-0.5 text-xs font-medium">{r.action}</p>}
            </div>
          ))
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{d.report}</DialogTitle>
          </DialogHeader>
          <form onSubmit={report} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="discDate">{t.common.date}</Label>
                <Input id="discDate" type="date" dir="ltr" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{d.severity}</Label>
                <Select value={form.severity} onValueChange={(v) => setForm({ ...form, severity: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SEVERITIES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {sevLabel(t, s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{d.category}</Label>
              <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {catLabel(t, c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="discDesc">{d.description}</Label>
              <Textarea id="discDesc" rows={3} required minLength={3} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="discAction">
                {d.actionTaken} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Input id="discAction" maxLength={300} value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.parentNotified} onCheckedChange={(v) => setForm({ ...form, parentNotified: v === true })} />
              {d.parentNotified}
            </label>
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
      {confirmDialog}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Status actions: transfer / withdrawal / graduation / re-activation
// ---------------------------------------------------------------------------

const STATUSES = ["ACTIVE", "SUSPENDED", "WITHDRAWN", "GRADUATED", "TRANSFERRED"] as const

export function StatusActions({ studentId, status }: { studentId: string; status: string }) {
  const t = useT()
  const s = t.students
  const router = useRouter()

  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [target, setTarget] = useState<string>("")
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")

  const stLabel = (v: string) => s[`st${v.charAt(0)}${v.slice(1).toLowerCase()}` as keyof typeof s] as string

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!target || target === status) return
    setSaving(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: target, leavingReason: reason, leavingNote: note }),
      })
      toast.success(s.statusSaved)
      setOpen(false)
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setTarget(status === "ACTIVE" ? "WITHDRAWN" : "ACTIVE"); setReason(""); setNote(""); setOpen(true) }}>
        {s.changeStatus}
      </Button>

      <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{s.changeStatus}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{t.common.status}</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((st) => (
                    <SelectItem key={st} value={st} disabled={st === status}>
                      {stLabel(st)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(target === "WITHDRAWN" || target === "TRANSFERRED" || target === "GRADUATED") && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="leaveReason">{s.leavingReason}</Label>
                  <Input id="leaveReason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="leaveNote">{s.leavingNote}</Label>
                  <Textarea id="leaveNote" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
                <p className="text-muted-foreground text-xs">{s.history}: {s.enrollments}</p>
              </>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving || !target || target === status}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
