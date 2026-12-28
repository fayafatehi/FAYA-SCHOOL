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
import { Switch } from "@/components/ui/switch"
import { useLocale, useT } from "@/components/app/locale-provider"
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
  // S2: the "Block access" switch lives on the link between this guardian and
  // this child. Staff with guardians:read see THAT it is blocked; the reason
  // arrives only for guardians:manage (the API nulls it for readers).
  accessBlocked: boolean
  blockedReason: string | null
}

// Guardian relationship enum -> existing dictionary keys (students.father/mother/other).
const RELATIONSHIP_KEYS = { FATHER: "father", MOTHER: "mother", OTHER: "other" } as const

export function GuardiansPanel({
  studentId,
  guardians,
  canInvite,
  canManage,
}: {
  studentId: string
  guardians: GuardianRow[]
  canInvite: boolean
  canManage: boolean
}) {
  const t = useT()
  const { dir } = useLocale()
  const [rows, setRows] = useState(guardians)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ fullName: "", fullNameAr: "", relationship: "FATHER", phone: "", email: "", occupation: "", isPrimary: false })
  const [saving, setSaving] = useState(false)
  const [blockTarget, setBlockTarget] = useState<GuardianRow | null>(null)
  const [blockReason, setBlockReason] = useState("")
  const [blockBusy, setBlockBusy] = useState(false)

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

  function requestBlock(row: GuardianRow, next: boolean) {
    if (next) {
      // Block: ask for the required reason first.
      setBlockTarget(row)
      setBlockReason("")
      return
    }
    // Unblock: the server clears the reason; a light confirm first.
    if (!window.confirm(t.students.unblockConfirmBody)) return
    void patchBlock(row, false, "")
  }

  async function patchBlock(row: GuardianRow, blocked: boolean, reason: string) {
    setBlockBusy(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/guardians`, {
        method: "PATCH",
        body: JSON.stringify({ guardianId: row.guardianId, accessBlocked: blocked, blockedReason: reason }),
      })
      setRows((r) => r.map((g) => (g.id === row.id ? { ...g, accessBlocked: blocked, blockedReason: blocked ? reason : null } : g)))
      toast.success(t.common.saved)
      setBlockTarget(null)
      setBlockReason("")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBlockBusy(false)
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
      {/* S2: custody is informational. The switch that changes access is the
          "Block access" switch, and only for guardians:manage. */}
      <p className="text-muted-foreground mb-3 text-xs">{t.students.custodyNote}</p>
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
                {g.accessBlocked && (
                  <Badge variant="destructive" title={canManage ? (g.blockedReason ?? "") : undefined}>
                    {t.students.accessBlocked}
                  </Badge>
                )}
              </div>
              <div className="text-muted-foreground text-xs" dir="ltr">
                {g.phone} {g.email ? `· ${g.email}` : ""}
              </div>
              {g.accessBlocked && canManage && g.blockedReason && (
                <div className="text-muted-foreground mt-1 text-xs">
                  {t.students.blockReason.replace(/\s*\(.*\)\s*$/, "")}: {g.blockedReason}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canManage && (
                <div className="flex items-center gap-1.5">
                  <Switch
                    checked={g.accessBlocked}
                    onCheckedChange={(v) => requestBlock(g, v)}
                    aria-label={g.accessBlocked ? t.students.unblockAccess : t.students.blockAccess}
                    disabled={blockBusy}
                  />
                </div>
              )}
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

      {/* S2: blocking asks for a required reason. The reason is stored on the
          link (guardians:manage only) — the audit log never receives it. */}
      <Dialog open={!!blockTarget} onOpenChange={(v) => !v && setBlockTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.students.blockConfirmTitle}</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground text-sm">{t.students.blockConfirmBody}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (blockTarget) void patchBlock(blockTarget, true, blockReason.trim())
            }}
            className="grid gap-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="block-reason">{t.students.blockReason}</Label>
              <Input
                id="block-reason"
                required
                dir={dir}
                value={blockReason}
                placeholder={t.students.blockReasonPlaceholder}
                onChange={(e) => setBlockReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBlockTarget(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" variant="destructive" disabled={blockBusy || blockReason.trim().length === 0}>
                {t.students.blockAccess}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
