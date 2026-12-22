"use client"

import { useEffect, useState } from "react"
import { Save, ShieldCheck } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"

interface RoleRow {
  id: string
  key: string
  name: string
  nameAr: string
  description: string | null
  isSystem: boolean
  userCount: number
  permissionKeys: string[]
}
interface PermissionDef {
  key: string
  name: string
  nameAr: string
  category: string
}

export function RolesClient() {
  const t = useT()
  const r = t.roles
  const { locale } = useLocale()

  const [catalog, setCatalog] = useState<PermissionDef[]>([])
  const [roles, setRoles] = useState<RoleRow[]>([])
  const [selected, setSelected] = useState<RoleRow | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    apiRequest<{ catalog: PermissionDef[]; roles: RoleRow[] }>("/api/v1/roles")
      .then((d) => {
        setCatalog(d.catalog)
        setRoles(d.roles)
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : t.common.errorGeneric))
  }, [t])

  function openRole(role: RoleRow) {
    setSelected(role)
    setChecked(new Set(role.permissionKeys))
  }

  async function savePermissions() {
    if (!selected) return
    setSaving(true)
    try {
      await apiRequest(`/api/v1/roles/${selected.id}`, { method: "PUT", body: JSON.stringify({ permissionKeys: Array.from(checked) }) })
      toast.success(r.saved)
      setSelected(null)
      const d = await apiRequest<{ catalog: PermissionDef[]; roles: RoleRow[] }>("/api/v1/roles")
      setRoles(d.roles)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  const categories = Array.from(new Set(catalog.map((p) => p.category)))

  return (
    <div>
      <PageHeader title={r.title} subtitle={r.subtitle} />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {roles.map((role) => (
          <Card key={role.id}>
            <CardContent className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="text-primary size-4" />
                  <span className="font-semibold">{locale === "ar" ? role.nameAr : role.name}</span>
                </div>
                <Badge variant={role.key === "SUPER_ADMIN" ? "warning" : "secondary"}>{role.key}</Badge>
              </div>
              {role.description && <p className="text-muted-foreground text-xs">{role.description}</p>}
              <div className="text-muted-foreground text-xs">
                {r.permissionsFor}: {role.key === "SUPER_ADMIN" ? catalog.length : role.permissionKeys.length} · {r.members}: {role.userCount}
              </div>
              <Button size="sm" variant="outline" className="w-full" onClick={() => openRole(role)}>
                {r.permissionsFor}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {r.permissionsFor}: {selected && (locale === "ar" ? selected.nameAr : selected.name)}
            </DialogTitle>
            <p className="text-muted-foreground text-xs">{r.readOnlyHint}</p>
          </DialogHeader>
          {selected?.key === "SUPER_ADMIN" ? (
            <p className="text-muted-foreground rounded-md bg-muted px-3 py-4 text-center text-sm">* wildcard — all permissions granted</p>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setChecked(new Set(catalog.map((p) => p.key)))}
                >
                  {r.enableAll}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setChecked(new Set())}>
                  {r.clearAll}
                </Button>
              </div>
              {categories.map((cat) => (
                <div key={cat}>
                  <div className="text-muted-foreground mb-1.5 text-xs font-semibold uppercase tracking-wide">{cat}</div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {catalog
                      .filter((p) => p.category === cat)
                      .map((p) => (
                        <label key={p.key} className="hover:bg-accent/50 flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
                          <Checkbox
                            checked={checked.has(p.key)}
                            onCheckedChange={(c) =>
                              setChecked((prev) => {
                                const next = new Set(prev)
                                if (c) next.add(p.key)
                                else next.delete(p.key)
                                return next
                              })
                            }
                          />
                          <span className="min-w-0 truncate">{locale === "ar" ? p.nameAr : p.name}</span>
                          <span className="text-muted-foreground ms-auto font-mono text-[10px]" dir="ltr">
                            {p.key}
                          </span>
                        </label>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelected(null)}>
              {t.common.cancel}
            </Button>
            <Button onClick={savePermissions} disabled={saving || selected?.key === "SUPER_ADMIN"}>
              <Save className="size-4" />
              {saving ? t.common.saving : t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
