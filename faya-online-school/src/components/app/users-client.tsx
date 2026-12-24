"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, Pencil, ShieldCheck } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DataTable } from "@/components/app/data-table"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

interface UserRow {
  id: string
  email: string
  fullName: string
  fullNameAr: string | null
  locale: string
  isActive: boolean
  mfaEnabled: boolean
  lastLoginAt: string | null
  roles: { key: string; name: string; nameAr: string }[]
}

export function UsersClient({
  allRoles,
  me,
  can,
}: {
  allRoles: { key: string; name: string; nameAr: string; canGrant: boolean }[]
  me: { id: string; isSuperAdmin: boolean }
  can: { create: boolean; update: boolean; delete: boolean }
}) {
  const t = useT()
  const { locale } = useLocale()

  const [rows, setRows] = useState<UserRow[]>([])
  const [meta, setMeta] = useState({ page: 1, pages: 1, total: 0 })
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ email: "", password: "", fullName: "", fullNameAr: "", locale: "en", isActive: true, roleKeys: [] as string[] })

  // The server decides; these only hide what it would refuse.
  const canEdit = (row: UserRow) => can.update && (me.isSuperAdmin || !row.roles.some((r) => r.key === "SUPER_ADMIN"))
  const savedRoles = rows.find((r) => r.id === editingId)?.roles.map((r) => r.key) ?? []

  const load = useCallback(
    async (page = 1) => {
      setLoading(true)
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: "12" })
        if (search) params.set("search", search)
        const data = await apiRequest<{ meta: typeof meta; items: UserRow[] }>(`/api/v1/users?${params}`)
        setRows(data.items)
        setMeta(data.meta)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
      } finally {
        setLoading(false)
      }
    },
    [search, t]
  )

  useEffect(() => {
    const timer = setTimeout(() => load(1), search ? 350 : 0)
    return () => clearTimeout(timer)
  }, [search]) // eslint-disable-line react-hooks/exhaustive-deps

  function openCreate() {
    setEditingId(null)
    setForm({ email: "", password: "", fullName: "", fullNameAr: "", locale: "en", isActive: true, roleKeys: [] })
    setDialogOpen(true)
  }

  async function openEdit(row: UserRow) {
    setEditingId(row.id)
    setForm({
      email: row.email,
      password: "",
      fullName: row.fullName,
      fullNameAr: row.fullNameAr ?? "",
      locale: row.locale,
      isActive: row.isActive,
      roleKeys: row.roles.map((r) => r.key),
    })
    setDialogOpen(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      if (editingId) {
        await apiRequest(`/api/v1/users/${editingId}`, {
          method: "PUT",
          body: JSON.stringify({
            fullName: form.fullName,
            fullNameAr: form.fullNameAr,
            locale: form.locale,
            isActive: form.isActive,
            password: form.password || undefined,
            roleKeys: form.roleKeys,
          }),
        })
      } else {
        await apiRequest("/api/v1/users", { method: "POST", body: JSON.stringify(form) })
      }
      toast.success(t.users.userSaved)
      setDialogOpen(false)
      load(meta.page)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(row: UserRow) {
    try {
      await apiRequest(`/api/v1/users/${row.id}`, { method: "PUT", body: JSON.stringify({ isActive: !row.isActive }) })
      load(meta.page)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    }
  }

  return (
    <div>
      <PageHeader
        title={t.users.title}
        subtitle={t.users.subtitle}
        actions={
          can.create ? (
            <Button onClick={openCreate}>
              <Plus className="size-4" /> {t.users.add}
            </Button>
          ) : null
        }
      />

      <Card className="py-0">
        <CardContent className="py-0">
          <div className="flex flex-wrap items-center gap-2 border-b py-3">
            <Input placeholder={t.common.search} value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
            <div className="text-muted-foreground ms-auto text-xs">
              {t.common.showing} {rows.length} {t.common.of} {meta.total}
            </div>
          </div>

          <DataTable<UserRow>
            loading={loading}
            rows={rows}
            page={meta.page}
            pages={meta.pages}
            onPageChange={(p) => load(p)}
            empty={t.common.noResults}
            columns={[
              {
                key: "email",
                header: t.common.email,
                render: (r) => (
                  <div>
                    <div className="font-medium" dir="ltr">
                      {r.email}
                    </div>
                    <div className="text-muted-foreground text-xs">{locale === "ar" && r.fullNameAr ? r.fullNameAr : r.fullName}</div>
                  </div>
                ),
              },
              {
                key: "roles",
                header: t.users.roles,
                render: (r) => (
                  <div className="flex flex-wrap gap-1">
                    {r.roles.map((role) => (
                      <Badge key={role.key} variant="outline">
                        {locale === "ar" ? role.nameAr : role.name}
                      </Badge>
                    ))}
                  </div>
                ),
              },
              {
                key: "mfa",
                header: t.users.mfa,
                render: (r) => <Badge variant={r.mfaEnabled ? "success" : "secondary"}>{r.mfaEnabled ? t.users.mfaOn : t.users.mfaOff}</Badge>,
              },
              {
                key: "lastLoginAt",
                header: t.users.lastLogin,
                render: (r) => <span className="text-muted-foreground text-xs">{r.lastLoginAt ? formatDateTime(r.lastLoginAt, locale) : t.users.never}</span>,
              },
              {
                key: "isActive",
                header: t.common.status,
                render: (r) => (
                  <div className="flex items-center gap-2">
                    <Switch checked={r.isActive} onCheckedChange={() => toggleActive(r)} disabled={!canEdit(r)} aria-label={t.common.status} />
                    <span className="text-muted-foreground text-xs">{r.isActive ? t.common.active : t.common.inactive}</span>
                  </div>
                ),
              },
              {
                key: "actions",
                header: t.common.actions,
                className: "w-16",
                render: (r) =>
                  canEdit(r) ? (
                    <Button variant="ghost" size="icon" className="size-7" onClick={() => openEdit(r)} aria-label={t.common.edit}>
                      <Pencil className="size-3.5" />
                    </Button>
                  ) : null,
              },
            ]}
          />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? t.users.edit : t.users.add}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t.common.email}</Label>
                <Input required type="email" dir="ltr" disabled={!!editingId} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{editingId ? t.users.newPassword : t.auth.passwordLabel}</Label>
                <Input
                  type="password"
                  dir="ltr"
                  minLength={editingId ? 0 : 8}
                  required={!editingId}
                  placeholder={editingId ? t.users.resetHint : ""}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t.users.fullName}</Label>
                <Input required dir="ltr" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{t.users.fullNameAr}</Label>
                <Input dir="rtl" value={form.fullNameAr} onChange={(e) => setForm({ ...form, fullNameAr: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{t.common.language}</Label>
                <Select value={form.locale} onValueChange={(v) => setForm({ ...form, locale: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="ar">العربية</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>{t.users.assignRoles}</Label>
              <p className="text-muted-foreground text-xs">{editingId === me.id ? t.users.ownRolesHint : t.users.roleLimitHint}</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {allRoles.map((role) => (
                  <label key={role.key} className="hover:bg-accent/50 flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
                    <Checkbox
                      checked={form.roleKeys.includes(role.key)}
                      disabled={editingId === me.id || (!role.canGrant && !savedRoles.includes(role.key))}
                      onCheckedChange={(checked) =>
                        setForm((f) => ({
                          ...f,
                          roleKeys: checked ? [...f.roleKeys, role.key] : f.roleKeys.filter((k) => k !== role.key),
                        }))
                      }
                    />
                    <ShieldCheck className="text-muted-foreground size-3.5" />
                    {locale === "ar" ? role.nameAr : role.name}
                  </label>
                ))}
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
    </div>
  )
}
