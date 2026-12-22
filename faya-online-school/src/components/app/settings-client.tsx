"use client"

import { useState } from "react"
import { toast } from "sonner"
import { School } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"

interface SchoolProfile {
  id: string
  name: string
  nameAr: string
  code: string
  timezone: string
  defaultLocale: string
  address: string | null
  addressAr: string | null
  phone: string | null
  email: string | null
}

export function SettingsClient({
  school,
  activeYear,
  activeTerm,
  canManage,
}: {
  school: SchoolProfile
  activeYear: { name: string; startDate: string; endDate: string } | null
  activeTerm: { name: string; startDate: string; endDate: string } | null
  canManage: boolean
}) {
  const t = useT()
  const s = t.settings
  const { locale } = useLocale()
  const [form, setForm] = useState({
    name: school.name,
    nameAr: school.nameAr,
    timezone: school.timezone,
    defaultLocale: school.defaultLocale,
    address: school.address ?? "",
    addressAr: school.addressAr ?? "",
    phone: school.phone ?? "",
    email: school.email ?? "",
  })
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/settings", { method: "PUT", body: JSON.stringify(form) })
      toast.success(s.saved)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader title={s.title} subtitle={s.subtitle} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <School className="text-primary size-4" /> {s.schoolProfile}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{s.name}</Label>
                <Input required dir="ltr" disabled={!canManage} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{s.nameAr}</Label>
                <Input required dir="rtl" disabled={!canManage} value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{s.code}</Label>
                <Input dir="ltr" disabled value={school.code} />
              </div>
              <div className="space-y-1.5">
                <Label>{s.timezone}</Label>
                <Input dir="ltr" disabled={!canManage} value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{s.defaultLocale}</Label>
                <Select value={form.defaultLocale} onValueChange={(v) => setForm({ ...form, defaultLocale: v })} disabled={!canManage}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="ar">العربية</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{s.phone}</Label>
                <Input dir="ltr" disabled={!canManage} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{s.email}</Label>
                <Input type="email" dir="ltr" disabled={!canManage} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{s.address}</Label>
                <Input dir="ltr" disabled={!canManage} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{s.addressAr}</Label>
                <Input dir="rtl" disabled={!canManage} value={form.addressAr} onChange={(e) => setForm({ ...form, addressAr: e.target.value })} />
              </div>
              {canManage && (
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={saving}>
                    {saving ? t.common.saving : t.common.save}
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{s.currentYear}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {activeYear ? (
              <div>
                <div className="font-display text-xl font-bold" dir="ltr">
                  {activeYear.name}
                </div>
                <div className="text-muted-foreground text-xs" dir="ltr">
                  {formatDate(activeYear.startDate, locale)} → {formatDate(activeYear.endDate, locale)}
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground">{t.common.none}</p>
            )}
            <div className="border-t pt-3">
              <div className="text-muted-foreground mb-1 text-xs">{s.currentTerm}</div>
              {activeTerm ? (
                <div className="flex items-center gap-2">
                  <Badge variant="success">{locale === "ar" ? activeTerm.name : activeTerm.name}</Badge>
                  <span className="text-muted-foreground text-xs" dir="ltr">
                    {formatDate(activeTerm.startDate, locale)} → {formatDate(activeTerm.endDate, locale)}
                  </span>
                </div>
              ) : (
                <p className="text-muted-foreground">{t.common.none}</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
