"use client"

import { useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { InviteButton } from "@/components/app/invite-button"

export interface GuardianRow {
  id: string
  guardianId: string
  isPrimary: boolean
  fullName: string
  fullNameAr: string | null
  relationship: string
  phone: string
  email: string | null
  occupation: string | null
  hasLogin: boolean
}

// Guardian relationship enum -> existing dictionary keys (students.father/mother/other).
const RELATIONSHIP_KEYS = { FATHER: "father", MOTHER: "mother", OTHER: "other" } as const

export function GuardiansPanel({ studentId, guardians, canInvite }: { studentId: string; guardians: GuardianRow[]; canInvite: boolean }) {
  const t = useT()
  const [rows, setRows] = useState(guardians)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ fullName: "", fullNameAr: "", relationship: "FATHER", phone: "", email: "", occupation: "", isPrimary: false })
  const [saving, setSaving] = useState(false)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/guardians`, { method: "POST", body: JSON.stringify(form) })
      toast.success(t.common.saved)
      setOpen(false)
      setForm({ fullName: "", fullNameAr: "", relationship: "FATHER", phone: "", email: "", occupation: "", isPrimary: false })
      const refreshed = await apiRequest<{ guardians: GuardianRow[] }>(`/api/v1/students/${studentId}`)
      setRows(refreshed.guardians)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function remove(guardianId: string) {
    try {
      await apiRequest(`/api/v1/students/${studentId}/guardians?guardianId=${guardianId}`, { method: "DELETE" })
      setRows((r) => r.filter((g) => g.guardianId !== guardianId))
      toast.success(t.common.deleted)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold">{t.students.guardiansTab}</h3>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Plus className="size-3.5" /> {t.students.addGuardian}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.length === 0 && <p className="text-muted-foreground text-sm">{t.common.noResults}</p>}
        {rows.map((g) => (
          // flex-wrap: at phone width the badges, phone and action buttons
          // must wrap to their own line instead of overlapping the buttons.
          <div key={g.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border px-3 py-2">
            <div className="min-w-0 basis-48">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium">{g.fullNameAr ?? g.fullName}</span>
                <Badge variant="outline">
                  {t.students[RELATIONSHIP_KEYS[g.relationship as keyof typeof RELATIONSHIP_KEYS] ?? "other"]}
                </Badge>
                {g.isPrimary && <Badge variant="success">{t.students.primary}</Badge>}
                {g.hasLogin && <Badge variant="info">{t.invitations.hasLogin}</Badge>}
              </div>
              <div className="text-muted-foreground text-xs" dir="ltr">
                {g.phone} {g.email ? `· ${g.email}` : ""}
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              {canInvite && !g.hasLogin && <InviteButton kind="GUARDIAN" recordId={g.guardianId} name={g.fullNameAr ?? g.fullName} iconOnly />}
              <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => remove(g.guardianId)} aria-label={t.common.delete}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.students.addGuardian}</DialogTitle>
          </DialogHeader>
          <form onSubmit={add} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{t.students.guardianName}</Label>
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{t.students.fullNameAr}</Label>
              <Input dir="rtl" value={form.fullNameAr} onChange={(e) => setForm({ ...form, fullNameAr: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t.students.relationship}</Label>
                <Select value={form.relationship} onValueChange={(v) => setForm({ ...form, relationship: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FATHER">{t.students.father}</SelectItem>
                    <SelectItem value="MOTHER">{t.students.mother}</SelectItem>
                    <SelectItem value="OTHER">{t.students.other}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t.common.phone}</Label>
                <Input required dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>
                {t.common.email} <span className="text-muted-foreground">({t.common.optional})</span>
              </Label>
              <Input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>
                {t.students.guardianOccupation} <span className="text-muted-foreground">({t.common.optional})</span>
              </Label>
              <Input value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} />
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
    </div>
  )
}
