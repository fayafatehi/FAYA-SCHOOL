"use client"

import { useState, useEffect} from "react"
import { toast } from "sonner"
import { HeartHandshake, School } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"
import { ConsentTextsCard } from "@/components/app/consent-texts-card"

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

export interface AbsenceSettings {
  enabled: boolean
  whatsapp: boolean
  titleEn: string
  titleAr: string
  bodyEn: string
  bodyAr: string
}

interface AiHelperSettings {
  enabled: boolean
  agreementNote: string
  agreementDate: string
}

interface WelfareSettings {
  officerUserId: string | null
  backupUserId: string | null
  workPhone: string
  candidates: { id: string; fullName: string; email: string }[]
  // L1.4: false when a named person's account is closed or no longer holds
  // the welfare officer role — the page shows a warning.
  officerValid: boolean
  backupValid: boolean
}

export function SettingsClient({
  school,
  activeYear,
  activeTerm,
  canManage,
  welfare,
  aiHelper,
  absence,
}: {
  school: SchoolProfile
  activeYear: { name: string; startDate: string; endDate: string } | null
  activeTerm: { name: string; startDate: string; endDate: string } | null
  canManage: boolean
  welfare: WelfareSettings
  aiHelper: AiHelperSettings
  absence: AbsenceSettings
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
  const [welfareForm, setWelfareForm] = useState({
    welfareOfficerUserId: welfare.officerUserId ?? "",
    welfareBackupUserId: welfare.backupUserId ?? "",
    welfareWorkPhone: welfare.workPhone ?? "",
  })
  const [saving, setSaving] = useState(false)
  const [savingWelfare, setSavingWelfare] = useState(false)
  // U4: the hidden areas — loaded once, edited here, saved with a second
  // press when something is in use (the server refuses first).
  const [areasList, setAreasList] = useState<{ key: string; name: string; nameAr: string }[]>([])
  const [usage, setUsage] = useState<Record<string, { label: string; count: number; blocks: boolean }> | null>(null)
  const [smallStart, setSmallStart] = useState<string[]>([])
  const [hiddenDraft, setHiddenDraft] = useState<string[]>([])
  const [savingAreas, setSavingAreas] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        const data = await apiRequest<{ hidden: string[]; areas: { key: string; name: string; nameAr: string }[]; usage: Record<string, { label: string; count: number; blocks: boolean }>; smallStart: string[] }>(
          "/api/v1/settings/areas"
        )
        setAreasList(data.areas)
        setUsage(data.usage)
        setSmallStart(data.smallStart)
        setHiddenDraft(data.hidden)
      } catch {
        /* the areas card stays empty when the school cannot read it */
      }
    })()
  }, [])
  const [absenceForm, setAbsenceForm] = useState({
    absenceEnabled: absence.enabled ? "1" : "0",
    absenceWhatsapp: absence.whatsapp ? "1" : "0",
    absenceTitleEn: absence.titleEn,
    absenceTitleAr: absence.titleAr,
    absenceBodyEn: absence.bodyEn,
    absenceBodyAr: absence.bodyAr,
  })
  const [savingAbsence, setSavingAbsence] = useState(false)
  const [aiForm, setAiForm] = useState({
    aiEnabled: aiHelper.enabled ? "1" : "0",
    aiAgreementNote: aiHelper.agreementNote,
    aiAgreementDate: aiHelper.agreementDate,
  })
  const [savingAi, setSavingAi] = useState(false)

  async function saveAi(e: React.FormEvent) {
    e.preventDefault()
    setSavingAi(true)
    try {
      await apiRequest("/api/v1/settings", { method: "PUT", body: JSON.stringify(aiForm) })
      toast.success(s.saved)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSavingAi(false)
    }
  }

  async function saveAbsence(e: React.FormEvent) {
    e.preventDefault()
    setSavingAbsence(true)
    try {
      await apiRequest("/api/v1/settings", { method: "PUT", body: JSON.stringify(absenceForm) })
      toast.success(s.saved)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSavingAbsence(false)
    }
  }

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

  async function saveWelfare(e: React.FormEvent) {
    e.preventDefault()
    setSavingWelfare(true)
    try {
      await apiRequest("/api/v1/settings", { method: "PUT", body: JSON.stringify(welfareForm) })
      toast.success(s.saved)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSavingWelfare(false)
    }
  }

  const officerSelect = (field: "welfareOfficerUserId" | "welfareBackupUserId", label: string, testid: string) => (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      <Select value={welfareForm[field] || "none"} onValueChange={(v) => setWelfareForm({ ...welfareForm, [field]: v === "none" ? "" : v })} disabled={!canManage}>
        <SelectTrigger className="w-full" data-testid={testid}>
          <SelectValue placeholder={s.welfareNone} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{s.welfareNone}</SelectItem>
          {welfare.candidates.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.fullName} <span className="text-muted-foreground" dir="ltr">· {c.email}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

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
            <CardTitle className="flex items-center gap-2 text-base">
              <HeartHandshake className="text-primary size-4" /> {s.welfareTitle}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveWelfare} className="space-y-3" data-testid="welfare-settings">
              <p className="text-muted-foreground text-sm">{s.welfareHint}</p>
              {(!welfare.officerValid || !welfare.backupValid) && (
                <p className="text-destructive text-sm" data-testid="welfare-invalid-warning">{s.welfareInvalidWarning}</p>
              )}
              {officerSelect("welfareOfficerUserId", s.welfareOfficer, "welfare-officer-select")}
              {officerSelect("welfareBackupUserId", s.welfareBackup, "welfare-backup-select")}
              {welfareForm.welfareOfficerUserId && welfareForm.welfareBackupUserId && welfareForm.welfareOfficerUserId === welfareForm.welfareBackupUserId && (
                <p className="text-destructive text-sm">{s.welfareSame}</p>
              )}
              <div className="grid gap-1.5">
                <Label>{s.welfareWorkPhone}</Label>
                <Input dir="ltr" disabled={!canManage} value={welfareForm.welfareWorkPhone} onChange={(e) => setWelfareForm({ ...welfareForm, welfareWorkPhone: e.target.value })} />
              </div>
              {canManage && (
                <Button type="submit" disabled={savingWelfare}>
                  {savingWelfare ? t.common.saving : t.common.save}
                </Button>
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

        {/* K2: the consent texts — a change is a new version and asks again. */}
        <ConsentTextsCard canManage={canManage} />

        {/* K6: the AI study helper — off until a written agreement exists. */}
        <Card data-testid="ai-helper-settings">
          <CardHeader>
            <CardTitle className="text-base">{t.aiHelper.settingsTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveAi} className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={aiForm.aiEnabled === "1"} onChange={(e) => setAiForm({ ...aiForm, aiEnabled: e.target.checked ? "1" : "0" })} disabled={!canManage} data-testid="ai-enabled" />
                {t.aiHelper.switchEnabled}
              </label>
              <div className="grid gap-1.5">
                <Label>{t.aiHelper.agreementNote}</Label>
                <textarea dir="auto" rows={2} disabled={!canManage} value={aiForm.aiAgreementNote} onChange={(e) => setAiForm({ ...aiForm, aiAgreementNote: e.target.value })} className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm" />
              </div>
              <div className="grid gap-1.5">
                <Label>{t.aiHelper.agreementDate}</Label>
                <Input dir="ltr" disabled={!canManage} value={aiForm.aiAgreementDate} onChange={(e) => setAiForm({ ...aiForm, aiAgreementDate: e.target.value })} />
              </div>
              <p className="text-muted-foreground text-xs">{t.aiHelper.consentNote}</p>
              {canManage && (
                <Button type="submit" disabled={savingAi}>
                  {savingAi ? t.common.saving : t.common.save}
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        {/* K4: the absence-message switches and templates. */}
        <Card data-testid="absence-settings">
          <CardHeader>
            <CardTitle className="text-base">{t.absenceMessages.settingsTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveAbsence} className="space-y-3" data-testid="absence-settings-form">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={absenceForm.absenceEnabled === "1"} onChange={(e) => setAbsenceForm({ ...absenceForm, absenceEnabled: e.target.checked ? "1" : "0" })} disabled={!canManage} data-testid="absence-enabled" />
                  {t.absenceMessages.switchEnabled}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={absenceForm.absenceWhatsapp === "1"} onChange={(e) => setAbsenceForm({ ...absenceForm, absenceWhatsapp: e.target.checked ? "1" : "0" })} disabled={!canManage} data-testid="absence-whatsapp" />
                  {t.absenceMessages.switchWhatsapp}
                </label>
              </div>
              <div className="grid gap-1.5">
                <Label dir="ltr">EN</Label>
                <Input dir="ltr" disabled={!canManage} value={absenceForm.absenceTitleEn} onChange={(e) => setAbsenceForm({ ...absenceForm, absenceTitleEn: e.target.value })} />
                <textarea dir="ltr" rows={3} disabled={!canManage} value={absenceForm.absenceBodyEn} onChange={(e) => setAbsenceForm({ ...absenceForm, absenceBodyEn: e.target.value })} className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm" />
              </div>
              <div className="grid gap-1.5">
                <Label dir="rtl">AR</Label>
                <Input dir="rtl" disabled={!canManage} value={absenceForm.absenceTitleAr} onChange={(e) => setAbsenceForm({ ...absenceForm, absenceTitleAr: e.target.value })} />
                <textarea dir="rtl" rows={3} disabled={!canManage} value={absenceForm.absenceBodyAr} onChange={(e) => setAbsenceForm({ ...absenceForm, absenceBodyAr: e.target.value })} className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm" />
              </div>
              <p className="text-muted-foreground text-xs">{t.absenceMessages.placeholders}</p>
              {canManage && (
                <Button type="submit" disabled={savingAbsence}>
                  {savingAbsence ? t.common.saving : t.common.save}
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      </div>

      {/* U4: the areas the school does not use — hidden on the server too. */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t.areas.title}</CardTitle>
          <p className="text-muted-foreground text-xs">{t.areas.hint}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2" data-testid="areas-usage">
            {usage &&
              Object.entries(usage).map(([key, u]) => (
                <span key={key} className={u.count > 0 ? "text-xs text-amber-600" : "text-xs text-muted-foreground"}>
                  {t.areas[u.label as keyof typeof t.areas] ?? u.label}: {u.count}
                </span>
              ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2" data-testid="areas-checkboxes">
            {areasList.map((a) => (
              <label key={a.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={hiddenDraft.includes(a.key)}
                  disabled={!canManage}
                  data-testid={`area-${a.key}`}
                  onChange={(e) =>
                    setHiddenDraft(e.target.checked ? [...hiddenDraft, a.key] : hiddenDraft.filter((x) => x !== a.key))
                  }
                />
                {locale === "ar" ? a.nameAr : a.name}
              </label>
            ))}
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setHiddenDraft((prev) => [...new Set([...prev, ...smallStart])])}
                data-testid="small-start"
              >
                {t.areas.smallStart}
              </Button>
              <Button
                size="sm"
                disabled={savingAreas}
                data-testid="areas-save"
                onClick={async () => {
                  setSavingAreas(true)
                  try {
                    await apiRequest("/api/v1/settings/areas", { method: "PUT", body: JSON.stringify({ areas: hiddenDraft }) })
                    toast.success(t.common.saved)
                  } catch (e) {
                    toast.error((e as Error).message)
                  } finally {
                    setSavingAreas(false)
                  }
                }}
              >
                {savingAreas ? t.common.saving : t.common.save}
              </Button>
            </div>
          )}
          <p className="text-muted-foreground text-xs">{t.areas.secondPressNote}</p>
        </CardContent>
      </Card>
    </div>
  )
}
