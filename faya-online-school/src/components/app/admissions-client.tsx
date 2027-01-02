"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { FileInput, Search, Check, GraduationCap } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatCard } from "@/components/app/stat-card"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"
import { allowedNextStatuses, admissionStatusLabelKey, type AdmissionStatus } from "@/lib/admissions-state"

interface GuardianMatchInfo {
  id: string
  fullName: string
  fullNameAr: string | null
  relationship: string
  phone: string
  email: string | null
  hasLogin: boolean
  children: { id: string; studentNo: string; fullName: string; fullNameAr: string | null }[]
}

interface ApplicationRow {
  id: string
  applicationNo: string
  fullName: string
  fullNameAr: string | null
  gender: string
  dateOfBirth: string
  targetGradeLevel: { id: string; name: string; nameAr: string } | null
  previousSchool: string | null
  parentName: string
  parentPhone: string
  parentEmail: string | null
  notes: string | null
  status: AdmissionStatus
  reviewNotes: string | null
  decidedAt: string | null
  createdAt: string
  convertedStudent: { id: string; studentNo: string } | null
}

interface ClassOption {
  id: string
  name: string
  nameAr: string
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

const PIPELINE: AdmissionStatus[] = ["NEW", "UNDER_REVIEW", "INTERVIEW", "WAITING", "APPROVED", "ENROLLED", "REJECTED"]

// Guardian relationship enum -> dictionary keys (students.father/mother/other).
const RELATIONSHIP_KEYS: Record<string, "father" | "mother" | "other"> = {
  FATHER: "father",
  MOTHER: "mother",
  OTHER: "other",
}

export function AdmissionsClient({ classes, canManage }: { classes: ClassOption[]; canManage: boolean }) {
  const t = useT()
  const a = t.admissions
  const { locale } = useLocale()

  const [rows, setRows] = useState<ApplicationRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("ALL")
  // T2: free seats and the number waiting per grade, worked out by the server.
  const [gradeSeats, setGradeSeats] = useState<{ gradeLevelId: string; name: string; nameAr: string; capacity: number; enrolled: number; approvedWaiting: number; free: number; waiting: number }[]>([])
  const [gradeFull, setGradeFull] = useState(false)
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [meta, setMeta] = useState<{ total: number } | null>(null)

  const { confirm, confirmDialog } = useConfirm()
  const [reviewApp, setReviewApp] = useState<ApplicationRow | null>(null)
  const [nextStatus, setNextStatus] = useState<string>("")
  const [reviewNotes, setReviewNotes] = useState("")
  const [saving, setSaving] = useState(false)

  const [enrollApp, setEnrollApp] = useState<ApplicationRow | null>(null)
  const [enrollClass, setEnrollClass] = useState("")
  // Review finding R1: staff decide who becomes the guardian. The default is
  // a NEW guardian; every existing guardian with the same phone is listed so
  // staff can confirm "same person" instead. A guardianId is only ever sent
  // when staff picked one.
  const [matches, setMatches] = useState<GuardianMatchInfo[]>([])
  const [matchesState, setMatchesState] = useState<"loading" | "ready" | "error">("ready")
  const [guardianChoice, setGuardianChoice] = useState<string>("new")
  // Asked for a new guardian, with nothing chosen at first: a wrong guess
  // would save every mother as the father.
  const [relationship, setRelationship] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "12" })
      if (search) params.set("search", search)
      if (statusFilter !== "ALL") params.set("status", statusFilter)
      const data = await apiRequest<{ meta: { total: number; pages: number }; counts: Record<string, number>; gradeSeats: typeof gradeSeats; items: ApplicationRow[] }>(
        `/api/v1/admissions?${params.toString()}`
      )
      setRows(data.items)
      setCounts(data.counts)
      setGradeSeats(data.gradeSeats ?? [])
      setPages(data.meta.pages)
      setMeta(data.meta)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter, t.common.errorGeneric])

  useEffect(() => {
    load()
  }, [load])

  function openReview(app: ApplicationRow) {
    setReviewApp(app)
    const next = allowedNextStatuses(app.status)[0] ?? ""
    setNextStatus(next)
    setReviewNotes(app.reviewNotes ?? "")
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault()
    if (nextStatus) await review(nextStatus, false)
  }

  async function review(status: string, overCapacity: boolean) {
    if (!reviewApp) return
    setSaving(true)
    try {
      await apiRequest(`/api/v1/admissions/${reviewApp.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewNotes, ...(overCapacity ? { overCapacity: true } : {}) }),
      })
      toast.success(t.common.saved)
      setReviewApp(null)
      load()
    } catch (err) {
      // T2: the grade has no free seat: the waiting list, or over the
      // capacity by somebody who manages classes, after the question.
      if (err instanceof ApiError && err.code === "GRADE_FULL") {
        if ((err.details as { canOverCapacity?: boolean } | undefined)?.canOverCapacity) {
          setGradeFull(true)
        } else {
          toast.error(`${a.gradeFull} — ${a.moveToWaiting}`)
          setNextStatus("WAITING")
        }
        return
      }
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function submitEnroll(e: React.FormEvent) {
    e.preventDefault()
    await enroll(false)
  }

  async function enroll(overCapacity: boolean) {
    if (!enrollApp) return
    setSaving(true)
    try {
      const body: Record<string, unknown> = { classRoomId: enrollClass, ...(overCapacity ? { overCapacity: true } : {}) }
      if (guardianChoice === "new") {
        body.guardianChoice = "new"
        body.guardianRelationship = relationship
      } else {
        body.guardianId = guardianChoice
      }
      const res = await apiRequest<{ studentId: string; studentNo: string }>(`/api/v1/admissions/${enrollApp.id}/enroll`, {
        method: "POST",
        body: JSON.stringify(body),
      })
      toast.success(`${a.enrolledAs}: ${res.studentNo}`)
      setEnrollApp(null)
      load()
    } catch (err) {
      if (err instanceof ApiError && err.code === "GUARDIAN_MATCH_REQUIRED") {
        // Same-phone guardians appeared while the dialog was open: show them.
        toast.error(a.guardianMatchRequired)
        openEnroll(enrollApp)
      } else if (err instanceof ApiError && err.code === "CLASS_FULL") {
        // The class is full: another class, or over the capacity by somebody
        // who manages classes, after this question.
        const d = (err.details ?? {}) as { capacity?: number; taken?: number; canOverCapacity?: boolean }
        const numbers = `${a.capacityTaken}: ${d.capacity ?? "?"} / ${d.taken ?? "?"}`
        if (d.canOverCapacity) confirm({ title: a.classFull, description: numbers, confirmLabel: a.fillOverCapacity, onConfirm: () => enroll(true) })
        else toast.error(`${a.classFull}. ${numbers}`)
      } else {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      }
    } finally {
      setSaving(false)
    }
  }

  function openEnroll(app: ApplicationRow) {
    setEnrollApp(app)
    setEnrollClass(classes[0]?.id ?? "")
    setGuardianChoice("new")
    setRelationship("")
    loadMatches(app)
  }

  function loadMatches(app: ApplicationRow) {
    setMatches([])
    setMatchesState("loading")
    apiRequest<{ matches: GuardianMatchInfo[] }>(`/api/v1/admissions/${app.id}/guardian-matches`)
      .then((res) => {
        setMatches(res.matches)
        setMatchesState("ready")
      })
      .catch(() => setMatchesState("error"))
  }

  // "Same person" keeps the saved guardian as they are, so staff see what the
  // application says differently before it is left behind.
  function notSaved(match: GuardianMatchInfo): string[] {
    if (!enrollApp) return []
    const same = (x: string | null, y: string | null) => (x ?? "").trim().toLowerCase() === (y ?? "").trim().toLowerCase()
    return [
      same(enrollApp.parentName, match.fullName) || same(enrollApp.parentName, match.fullNameAr) ? null : enrollApp.parentName,
      !enrollApp.parentEmail || same(enrollApp.parentEmail, match.email) ? null : enrollApp.parentEmail,
    ].filter((v): v is string => !!v)
  }

  const statusLabel = (s: AdmissionStatus) => a[admissionStatusLabelKey(s) as keyof typeof a] as string

  return (
    <div className="space-y-6">
      <PageHeader
        title={a.title}
        subtitle={a.subtitle}
        actions={
          <Button asChild variant="outline">
            <Link href="/apply">
              <FileInput className="size-4" /> {a.applyCta}
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
        {PIPELINE.map((s) => (
          <StatCard
            key={s}
            label={statusLabel(s)}
            value={counts[s] ?? 0}
            icon={s === "ENROLLED" ? GraduationCap : FileInput}
            tone={s === "REJECTED" ? "danger" : s === "APPROVED" || s === "ENROLLED" ? "saffron" : "default"}
          />
        ))}
      </div>

      <Card>
        <CardContent className="pt-6">
          {/* T2: free seats and the number waiting per grade, worked out by
              the server — nothing moves by itself. */}
          {gradeSeats.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {gradeSeats.filter((g) => g.capacity > 0 || g.waiting > 0).map((g) => (
                <span key={g.gradeLevelId} className="rounded-md border bg-muted/30 px-2 py-1">
                  {locale === "ar" ? g.nameAr : g.name}: {a.freeSeats} {g.free} · {a.waiting}: {g.waiting}
                </span>
              ))}
            </div>
          )}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="text-muted-foreground absolute top-2.5 start-3 size-4" />
              <Input
                className="ps-9"
                placeholder={t.common.search}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            </div>
            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v)
                setPage(1)
              }}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{a.filterStatus}</SelectItem>
                {PIPELINE.map((s) => (
                  <SelectItem key={s} value={s}>
                    {statusLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-start text-xs">
                  <th className="p-2 text-start font-medium">{a.applicationNo}</th>
                  <th className="p-2 text-start font-medium">{a.applicant}</th>
                  <th className="p-2 text-start font-medium">{a.targetGrade}</th>
                  <th className="p-2 text-start font-medium">{a.parent}</th>
                  <th className="p-2 text-start font-medium">{t.common.date}</th>
                  <th className="p-2 text-start font-medium">{t.common.status}</th>
                  <th className="p-2 text-start font-medium">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {loading &&
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={7} className="text-muted-foreground p-4 text-center">
                        {t.common.loading}
                      </td>
                    </tr>
                  ))}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-muted-foreground p-8 text-center text-sm">
                      {t.common.noResults}
                    </td>
                  </tr>
                )}
                {!loading &&
                  rows.map((app) => (
                    <tr key={app.id} className="border-b last:border-0">
                      <td className="p-2 font-mono text-xs" dir="ltr">
                        {app.applicationNo}
                      </td>
                      <td className="p-2">
                        <div className="font-medium">{locale === "ar" && app.fullNameAr ? app.fullNameAr : app.fullName}</div>
                        {app.convertedStudent && (
                          <Link href={`/admin/students/${app.convertedStudent.id}`} className="text-primary text-xs hover:underline">
                            {a.enrolledAs}: {app.convertedStudent.studentNo}
                          </Link>
                        )}
                      </td>
                      <td className="p-2">
                        {app.targetGradeLevel ? (locale === "ar" ? app.targetGradeLevel.nameAr : app.targetGradeLevel.name) : "—"}
                      </td>
                      <td className="p-2">
                        <div>{app.parentName}</div>
                        <div className="text-muted-foreground text-xs" dir="ltr">
                          {app.parentPhone}
                        </div>
                      </td>
                      <td className="text-muted-foreground p-2 text-xs">{formatDate(app.createdAt, locale)}</td>
                      <td className="p-2">
                        <Badge variant={STATUS_VARIANT[app.status] ?? "secondary"}>{statusLabel(app.status)}</Badge>
                      </td>
                      <td className="p-2">
                        {canManage && app.status !== "ENROLLED" && (
                          <div className="flex items-center gap-1">
                            {allowedNextStatuses(app.status).length > 0 && (
                              <Button size="sm" variant="outline" onClick={() => openReview(app)}>
                                {a.review}
                              </Button>
                            )}
                            {app.status === "APPROVED" && (
                              <Button
                                size="sm"
                                onClick={() => openEnroll(app)}
                              >
                                <GraduationCap className="size-3.5" /> {a.enroll}
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="text-muted-foreground mt-4 flex items-center justify-between text-sm">
              <span>
                {t.common.showing} {meta?.total ?? 0} {t.common.of} {pages}
              </span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  {t.common.previous}
                </Button>
                <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  {t.common.next}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Review dialog */}
      <Dialog open={!!reviewApp} onOpenChange={(o) => !o && setReviewApp(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {a.review} · {reviewApp?.applicationNo}
            </DialogTitle>
            <DialogDescription>
              {reviewApp ? (locale === "ar" && reviewApp.fullNameAr ? reviewApp.fullNameAr : reviewApp.fullName) : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitReview} className="grid gap-3">
            {reviewApp && allowedNextStatuses(reviewApp.status).length > 0 && (
              <div className="space-y-1.5">
                <Label>{a.move}</Label>
                <Select value={nextStatus} onValueChange={setNextStatus}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {allowedNextStatuses(reviewApp.status).map((s) => (
                      <SelectItem key={s} value={s}>
                        {statusLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>{a.reviewNotes}</Label>
              <Textarea rows={3} value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReviewApp(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving || !nextStatus}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Enroll dialog */}
      <Dialog open={!!enrollApp} onOpenChange={(o) => !o && setEnrollApp(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {a.enroll} · {enrollApp?.applicationNo}
            </DialogTitle>
            <DialogDescription>{a.enrollHint}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitEnroll} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{a.enrollClass}</Label>
              <Select value={enrollClass} onValueChange={setEnrollClass}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {locale === "ar" ? c.nameAr : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {enrollApp && (
              <dl className="bg-muted grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg p-3 text-sm" data-testid="application-parent">
                <dt className="text-muted-foreground">{a.guardianInApplication}</dt>
                <dd className="font-medium">{enrollApp.parentName}</dd>
                <dt className="text-muted-foreground">{t.common.phone}</dt>
                <dd><bdi dir="ltr">{enrollApp.parentPhone}</bdi></dd>
                <dt className="text-muted-foreground">{t.common.email}</dt>
                <dd className="break-all">{enrollApp.parentEmail ? <bdi dir="ltr">{enrollApp.parentEmail}</bdi> : "—"}</dd>
              </dl>
            )}

            {/* Review finding R1: staff choose the guardian. Default = new. */}
            {enrollApp && (
              <div className="space-y-1.5">
                <Label>{a.guardianChoose}</Label>
                {matchesState === "loading" && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
                {matchesState === "error" && (
                  <div className="bg-danger-soft text-danger-text space-y-2 rounded-lg p-3 text-sm" role="alert">
                    <p>{a.guardianLoadError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => loadMatches(enrollApp)}>
                      {t.common.retry}
                    </Button>
                  </div>
                )}
                {matchesState === "ready" && matches.length === 0 && (
                  <p className="text-muted-foreground text-sm">{a.guardianNoMatches}</p>
                )}
                {matchesState === "ready" && matches.length > 0 && (
                  <p className="text-muted-foreground text-sm">{a.guardianChooseHint}</p>
                )}
                {matchesState === "ready" && (
                  <div className="space-y-2">
                    <label
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${guardianChoice === "new" ? "border-primary bg-primary/5" : ""}`}
                    >
                      <input
                        type="radio"
                        name="guardian-choice"
                        className="mt-1"
                        checked={guardianChoice === "new"}
                        onChange={() => setGuardianChoice("new")}
                      />
                      <span className="flex-1">
                        <span className="block text-sm font-medium">{a.guardianNew}</span>
                        <span className="text-muted-foreground block text-xs">{a.guardianNewHint}</span>
                      </span>
                    </label>
                    {matches.map((m) => (
                      <label
                        key={m.id}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${guardianChoice === m.id ? "border-primary bg-primary/5" : ""}`}
                      >
                        <input
                          type="radio"
                          name="guardian-choice"
                          className="mt-1"
                          checked={guardianChoice === m.id}
                          onChange={() => setGuardianChoice(m.id)}
                        />
                        <span className="flex-1">
                          <span className="block text-sm font-medium">
                            {a.guardianSame}: {locale === "ar" && m.fullNameAr ? m.fullNameAr : m.fullName}
                          </span>
                          <span className="text-muted-foreground block text-xs">
                            {t.students[RELATIONSHIP_KEYS[m.relationship] ?? "other"]} · <span dir="ltr">{m.phone}</span> ·{" "}
                            {m.hasLogin ? a.guardianLogin : a.guardianNoLogin}
                          </span>
                          {m.children.length > 0 && (
                            <span className="text-muted-foreground block text-xs">
                              {a.guardianChildren}: {m.children.map((c) => (locale === "ar" && c.fullNameAr ? c.fullNameAr : c.fullName)).join(locale === "ar" ? "، " : ", ")}
                            </span>
                          )}
                          {guardianChoice === m.id && notSaved(m).length > 0 && (
                            <span className="bg-warning-soft text-warning-text mt-2 block rounded-md p-2 text-xs" data-testid="guardian-not-saved">
                              {a.guardianNotSaved}{" "}
                              {notSaved(m).map((v, i) => (
                                <span key={v}>
                                  {i > 0 && " · "}
                                  <bdi>{v}</bdi>
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            {matchesState === "ready" && guardianChoice === "new" && (
              <div className="space-y-1.5">
                <Label htmlFor="guardian-relationship">{t.students.relationship}</Label>
                <Select value={relationship} onValueChange={setRelationship}>
                  <SelectTrigger id="guardian-relationship" className="w-full" data-testid="guardian-relationship">
                    <SelectValue placeholder={a.guardianRelationshipChoose} />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(RELATIONSHIP_KEYS).map(([value, key]) => (
                      <SelectItem key={value} value={value}>
                        {t.students[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEnrollApp(null)}>
                {t.common.cancel}
              </Button>
              <Button
                type="submit"
                disabled={saving || !enrollClass || matchesState !== "ready" || (guardianChoice === "new" && !relationship)}
              >
                <Check className="size-4" /> {a.enroll}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* T2: the grade has no free seat — a deliberate choice: put the
          application on the waiting list, or (classes:manage) fill over
          capacity. */}
      <Dialog open={gradeFull} onOpenChange={setGradeFull}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.gradeFull}</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground text-sm">{a.overCapacityQuestion}</p>
          <DialogFooter>
            {reviewApp?.status !== "WAITING" && (
              <Button variant="outline" disabled={saving} onClick={() => { setGradeFull(false); void review("WAITING", false) }}>
                {a.putOnWaiting}
              </Button>
            )}
            <Button disabled={saving} onClick={() => { setGradeFull(false); void review("APPROVED", true) }}>
              {a.fillAnyway}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </div>
  )
}
