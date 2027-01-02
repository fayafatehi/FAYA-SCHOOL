"use client"

import { useState } from "react"
import { Send, SearchCheck, CircleCheck, PartyPopper } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"
import { admissionStatusLabelKey, type AdmissionStatus } from "@/lib/admissions-state"

interface GradeLevelOption {
  id: string
  name: string
  nameAr: string
}

interface TrackedApplication {
  applicationNo: string
  status: AdmissionStatus
  applicant: string
  targetGrade: { name: string; nameAr: string } | null
  createdAt: string
  decidedAt: string | null
}

const STATUS_VARIANT: Record<AdmissionStatus, "default" | "secondary" | "info" | "success" | "warning" | "destructive"> = {
  NEW: "info",
  UNDER_REVIEW: "warning",
  INTERVIEW: "warning",
  APPROVED: "success",
  REJECTED: "destructive",
  ENROLLED: "default",
  WAITING: "info",
}

const EMPTY = {
  fullName: "",
  fullNameAr: "",
  firstNameAr: "",
  fatherNameAr: "",
  grandfatherNameAr: "",
  familyNameAr: "",
  gender: "",
  dateOfBirth: "",
  nationality: "",
  targetGradeLevelId: "",
  previousSchool: "",
  parentName: "",
  parentPhone: "",
  parentEmail: "",
  notes: "",
}

export function ApplyForm({ gradeLevels }: { gradeLevels: GradeLevelOption[] }) {
  const t = useT()
  const a = t.apply
  const adm = t.admissions
  const { locale } = useLocale()

  const [form, setForm] = useState(EMPTY)
  const hasParts = [form.firstNameAr, form.fatherNameAr, form.grandfatherNameAr, form.familyNameAr].some((p) => p.trim() !== "")
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ applicationNo: string } | null>(null)

  const [trackNo, setTrackNo] = useState("")
  const [trackPhone, setTrackPhone] = useState("")
  const [tracking, setTracking] = useState(false)
  const [tracked, setTracked] = useState<TrackedApplication | null>(null)
  const [trackMiss, setTrackMiss] = useState(false)

  function set<K extends keyof typeof EMPTY>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await apiRequest<{ id: string; applicationNo: string }>("/api/v1/admissions", {
        method: "POST",
        body: JSON.stringify(form),
      })
      setResult(res)
      setForm(EMPTY)
    } catch (err) {
      if (err instanceof ApiError && err.code === "RATE_LIMITED") toast.error(a.rateLimited)
      else toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function track(e: React.FormEvent) {
    e.preventDefault()
    setTracking(true)
    setTrackMiss(false)
    try {
      const params = new URLSearchParams({ applicationNo: trackNo, phone: trackPhone })
      const res = await apiRequest<{ application: TrackedApplication | null }>(
        `/api/v1/admissions/lookup?${params.toString()}`
      )
      setTracked(res.application)
      if (!res.application) setTrackMiss(true)
    } catch (err) {
      if (err instanceof ApiError && err.code === "NOT_FOUND") {
        setTracked(null)
        setTrackMiss(true)
      } else {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      }
    } finally {
      setTracking(false)
    }
  }

  const statusLabel = (s: AdmissionStatus) =>
    adm[admissionStatusLabelKey(s) as keyof typeof adm] as string

  if (result) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-emerald-600/10 text-emerald-600">
            <PartyPopper className="size-7" />
          </span>
          <h2 className="font-display text-xl font-bold">{a.successTitle}</h2>
          <p className="text-muted-foreground text-sm">{a.successBody}</p>
          <p className="font-display bg-muted rounded-lg px-4 py-2 font-mono text-lg font-bold" dir="ltr">
            {result.applicationNo}
          </p>
          <p className="text-muted-foreground text-xs">{a.trackHint}</p>
          <Button variant="outline" onClick={() => setResult(null)}>
            {a.another}
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader>
          <h1 className="font-display text-xl font-semibold leading-none">{a.title}</h1>
          <CardDescription>{a.subtitle}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="fullName">{a.applicantName} *</Label>
              <Input
                id="fullName"
                required
                minLength={2}
                maxLength={120}
                value={form.fullName}
                onChange={(e) => set("fullName", e.target.value)}
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="fullNameAr">
                {a.applicantNameAr} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Input
                id="fullNameAr"
                dir="rtl"
                maxLength={120}
                value={form.fullNameAr}
                onChange={(e) => set("fullNameAr", e.target.value)}
              />
            </div>
            {/* T1: the Arabic name in parts — optional; when first and family
                are filled the server builds the full Arabic name from them. */}
            <div className="space-y-1.5">
              <Label htmlFor="firstNameAr">{t.students.firstNameAr}</Label>
              <Input id="firstNameAr" dir="rtl" required={hasParts} maxLength={60} value={form.firstNameAr} onChange={(e) => set("firstNameAr", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fatherNameAr">{t.students.fatherNameAr}</Label>
              <Input id="fatherNameAr" dir="rtl" maxLength={60} value={form.fatherNameAr} onChange={(e) => set("fatherNameAr", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grandfatherNameAr">{t.students.grandfatherNameAr}</Label>
              <Input id="grandfatherNameAr" dir="rtl" maxLength={60} value={form.grandfatherNameAr} onChange={(e) => set("grandfatherNameAr", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="familyNameAr">{t.students.familyNameAr}</Label>
              <Input id="familyNameAr" dir="rtl" required={hasParts} maxLength={60} value={form.familyNameAr} onChange={(e) => set("familyNameAr", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{a.gender} *</Label>
              <Select value={form.gender} onValueChange={(v) => set("gender", v)} required>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MALE">{t.students.male}</SelectItem>
                  <SelectItem value="FEMALE">{t.students.female}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dob">{a.dob} *</Label>
              <Input id="dob" type="date" dir="ltr" required value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nationality">
                {a.nationality} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Input id="nationality" maxLength={60} value={form.nationality} onChange={(e) => set("nationality", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{a.grade}</Label>
              <Select value={form.targetGradeLevelId} onValueChange={(v) => set("targetGradeLevelId", v)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  {gradeLevels.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {locale === "ar" ? g.nameAr : g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="previousSchool">
                {a.previousSchool} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Input id="previousSchool" maxLength={120} value={form.previousSchool} onChange={(e) => set("previousSchool", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="parentName">{a.parentName} *</Label>
              <Input id="parentName" required minLength={2} maxLength={120} value={form.parentName} onChange={(e) => set("parentName", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="parentPhone">{a.parentPhone} *</Label>
              <Input id="parentPhone" type="tel" dir="ltr" required minLength={5} maxLength={30} value={form.parentPhone} onChange={(e) => set("parentPhone", e.target.value)} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="parentEmail">
                {a.parentEmail} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Input id="parentEmail" type="email" dir="ltr" maxLength={120} value={form.parentEmail} onChange={(e) => set("parentEmail", e.target.value)} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="notes">
                {a.notes} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Textarea id="notes" rows={3} maxLength={500} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" disabled={saving} className="w-full md:w-auto">
                <Send className="size-4" /> {saving ? a.submitting : a.submit}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card id="status" className="h-fit scroll-mt-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SearchCheck className="text-primary size-4" /> {a.track}
          </CardTitle>
          <CardDescription>{a.trackHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={track} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="trackNo">{adm.applicationNo}</Label>
              <Input
                id="trackNo"
                dir="ltr"
                placeholder="FAYA-ADM-0001"
                required
                value={trackNo}
                onChange={(e) => setTrackNo(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trackPhone">{a.parentPhone}</Label>
              <Input id="trackPhone" type="tel" dir="ltr" required value={trackPhone} onChange={(e) => setTrackPhone(e.target.value)} />
            </div>
            <Button type="submit" variant="outline" className="w-full" disabled={tracking}>
              {tracking ? t.common.loading : a.trackBtn}
            </Button>
          </form>

          {trackMiss && (
            <p className="text-destructive mt-3 text-sm">{a.trackNotFound}</p>
          )}

          {tracked && (
            <div className="mt-4 space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground text-xs" dir="ltr">
                  {tracked.applicationNo}
                </span>
                <Badge variant={STATUS_VARIANT[tracked.status] ?? "secondary"}>{statusLabel(tracked.status)}</Badge>
              </div>
              <div className="font-medium">{tracked.applicant}</div>
              {tracked.targetGrade && (
                <div className="text-muted-foreground text-xs">
                  {a.grade}: {locale === "ar" ? tracked.targetGrade.nameAr : tracked.targetGrade.name}
                </div>
              )}
              <div className="text-muted-foreground text-xs">
                {a.submittedOn}: {formatDate(tracked.createdAt, locale)}
              </div>
              {tracked.decidedAt && (
                <div className="text-muted-foreground text-xs">
                  {a.decidedOn}: {formatDate(tracked.decidedAt, locale)}
                </div>
              )}
              <div className="flex items-center gap-1.5 text-xs text-emerald-600">
                <CircleCheck className="size-3.5" /> {statusLabel(tracked.status)}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
