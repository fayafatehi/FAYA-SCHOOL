"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

interface EventRow {
  id: string
  title: string
  titleAr: string | null
  description: string | null
  type: string
  startAt: string
  location: string | null
  audience: string | null
}

const TYPE_VARIANT: Record<string, "destructive" | "success" | "info" | "warning" | "secondary"> = {
  EXAM: "destructive",
  HOLIDAY: "success",
  MEETING: "info",
  ACTIVITY: "warning",
  DEADLINE: "secondary",
}

const emptyForm = { title: "", titleAr: "", description: "", type: "ACTIVITY", startAt: "", endAt: "", location: "", audience: "ALL" }

export function CalendarClient({ canManage }: { canManage: boolean }) {
  const t = useT()
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [rows, setRows] = useState<EventRow[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await apiRequest<EventRow[]>("/api/v1/events"))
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
      await apiRequest("/api/v1/events", { method: "POST", body: JSON.stringify(form) })
      toast.success(t.common.saved)
      setDialogOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function remove(row: EventRow) {
    confirm({
      title: t.common.confirmDelete,
      description: locale === "ar" && row.titleAr ? row.titleAr : row.title,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/events?id=${row.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          load()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
        }
      },
    })
  }

  return (
    <div>
      <PageHeader
        title={t.nav.calendar}
        subtitle={locale === "ar" ? "أحداث ومواعيد المدرسة" : "School events and key dates"}
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setForm(emptyForm)
                setDialogOpen(true)
              }}
            >
              <Plus className="size-4" /> {t.common.add}
            </Button>
          ) : null
        }
      />

      {loading ? (
        <p className="text-muted-foreground text-sm">{t.common.loading}</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t.common.noResults}</p>
      ) : (
        <div className="space-y-2">
          {rows.map((ev) => (
            <Card key={ev.id} className="py-3">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{locale === "ar" && ev.titleAr ? ev.titleAr : ev.title}</span>
                    <Badge variant={TYPE_VARIANT[ev.type] ?? "secondary"}>{ev.type}</Badge>
                  </div>
                  {ev.description && <p className="text-muted-foreground mt-0.5 line-clamp-1 text-xs">{ev.description}</p>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-muted-foreground text-xs">{formatDateTime(ev.startAt, locale)}</span>
                  {ev.location && <span className="text-muted-foreground text-xs">{ev.location}</span>}
                  {canManage && (
                    <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => remove(ev)}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.common.add}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t.announcements.titleField}</Label>
                <Input required dir="ltr" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{t.announcements.titleFieldAr}</Label>
                <Input dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{t.common.date}</Label>
                <Input required type="datetime-local" dir="ltr" value={form.startAt} onChange={(e) => setForm({ ...form, startAt: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Event type</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EXAM">EXAM</SelectItem>
                    <SelectItem value="HOLIDAY">HOLIDAY</SelectItem>
                    <SelectItem value="MEETING">MEETING</SelectItem>
                    <SelectItem value="ACTIVITY">ACTIVITY</SelectItem>
                    <SelectItem value="DEADLINE">DEADLINE</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t.common.select} — location</Label>
                <Input dir="ltr" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t.common.notes}</Label>
              <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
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
