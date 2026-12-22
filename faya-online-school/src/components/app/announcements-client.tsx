"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, Pencil, Trash2, Pin } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

interface AnnouncementRow {
  id: string
  title: string
  titleAr: string
  body: string
  bodyAr: string
  audience: string
  pinned: boolean
  publishAt: string
}

const emptyForm = { title: "", titleAr: "", body: "", bodyAr: "", audience: "ALL", pinned: false }

export function AnnouncementsClient({ canManage }: { canManage: boolean }) {
  const t = useT()
  const an = t.announcements
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [rows, setRows] = useState<AnnouncementRow[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await apiRequest<AnnouncementRow[]>("/api/v1/announcements"))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
  }, [load])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      if (editingId) {
        await apiRequest("/api/v1/announcements", { method: "PUT", body: JSON.stringify({ id: editingId, ...form }) })
      } else {
        await apiRequest("/api/v1/announcements", { method: "POST", body: JSON.stringify(form) })
      }
      toast.success(an.saved)
      setDialogOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function remove(row: AnnouncementRow) {
    confirm({
      description: an.deleteConfirm,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/announcements?id=${row.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          load()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
        }
      },
    })
  }

  const AUD_LABELS: Record<string, string> = {
    ALL: an.audAll,
    TEACHERS: an.audTeachers,
    STUDENTS: an.audStudents,
    PARENTS: an.audParents,
    STAFF: an.audStaff,
  }

  return (
    <div>
      <PageHeader
        title={an.title}
        subtitle={an.subtitle}
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setEditingId(null)
                setForm(emptyForm)
                setDialogOpen(true)
              }}
            >
              <Plus className="size-4" /> {an.add}
            </Button>
          ) : null
        }
      />

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t.common.noResults}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((row) => (
            <Card key={row.id}>
              <CardContent className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {row.pinned && <Pin className="text-[#F2AE1C] size-4 shrink-0" />}
                    <h3 className="truncate font-semibold">{locale === "ar" ? row.titleAr : row.title}</h3>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        onClick={() => {
                          setEditingId(row.id)
                          setForm({ title: row.title, titleAr: row.titleAr, body: row.body, bodyAr: row.bodyAr, audience: row.audience, pinned: row.pinned })
                          setDialogOpen(true)
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => remove(row)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
                <p className="text-muted-foreground line-clamp-3 text-sm">{locale === "ar" ? row.bodyAr : row.body}</p>
                <div className="flex items-center justify-between">
                  <Badge variant="outline">{AUD_LABELS[row.audience] ?? row.audience}</Badge>
                  <span className="text-muted-foreground text-[11px]">{formatDateTime(row.publishAt, locale)}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? an.edit : an.add}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{an.titleField}</Label>
                <Input required dir="ltr" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{an.titleFieldAr}</Label>
                <Input required dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{an.body}</Label>
                <Textarea required rows={4} dir="ltr" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{an.bodyAr}</Label>
                <Textarea required rows={4} dir="rtl" value={form.bodyAr} onChange={(e) => setForm({ ...form, bodyAr: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{an.audience}</Label>
                <Select value={form.audience} onValueChange={(v) => setForm({ ...form, audience: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">{an.audAll}</SelectItem>
                    <SelectItem value="TEACHERS">{an.audTeachers}</SelectItem>
                    <SelectItem value="STUDENTS">{an.audStudents}</SelectItem>
                    <SelectItem value="PARENTS">{an.audParents}</SelectItem>
                    <SelectItem value="STAFF">{an.audStaff}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                <Label>{an.pinned}</Label>
                <Switch checked={form.pinned} onCheckedChange={(v) => setForm({ ...form, pinned: v })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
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
    </div>
  )
}
