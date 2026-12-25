"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { useConfirm } from "@/components/app/confirm"
import { toast } from "sonner"

interface ClassOption {
  id: string
  name: string
  nameAr: string
}

interface Definition {
  id: string
  code: string
  name: string
  nameAr: string
  description: string | null
  descriptionAr: string | null
  icon: string
  color: string
  rule: string | null
  threshold: number | null
  isActive: boolean
  _count?: { studentBadges: number }
}

interface StudentBadgeRow {
  id: string
  awardedAt: string
  note: string | null
  auto: boolean
  badge: { id: string; code: string; name: string; nameAr: string; icon: string }
  awardedByName: string | null
  awardedByNameAr: string | null
}

interface PortfolioItem {
  id: string
  kind: string
  title: string
  titleAr: string | null
  description: string | null
  descriptionAr: string | null
  fileName: string | null
  hasFile: boolean
  canModify: boolean
  date: string
  createdByName?: string | null
  createdByNameAr?: string | null
  comments?: { id: string; body: string; createdAt: string; authorName: string; authorNameAr: string | null }[]
}

const RULES = ["ATTENDANCE_PCT", "GRADE_AVG", "HOMEWORK_ON_TIME", "LIBRARY_LOANS"] as const

const emptyForm = {
  code: "",
  name: "",
  nameAr: "",
  description: "",
  descriptionAr: "",
  icon: "🏅",
  color: "#f59e0b",
  rule: "MANUAL",
  threshold: "95",
  isActive: true,
}

/**
 * FUT-09 admin screen: badge definitions + manual awards + the auto sync on
 * one tab, the per-student portfolio manager on the other. D3 — every button
 * matches exactly what the API allows: canAwardBadges (a portal admin — a
 * principal included) gives and takes back badges by hand, canManageBadges
 * (academic:manage) defines badges and runs the sync, canDeletePortfolio (a
 * portal admin) deletes any portfolio item. The add form is GONE: the API
 * refuses admin additions every time — the tab reads items and comments.
 */
export function AchievementsAdminClient({
  canAwardBadges,
  canManageBadges,
  canDeletePortfolio,
}: {
  canAwardBadges: boolean
  canManageBadges: boolean
  canDeletePortfolio: boolean
}) {
  const t = useT()
  const { locale } = useLocale()
  const a = t.adminAchievements
  const ach = t.achievements
  const pick = (en: string, ar: string | null | undefined) => (locale === "ar" && ar ? ar : en)
  const { confirm, confirmDialog } = useConfirm()

  // ---------------------------------------------------------------- badges
  const [definitions, setDefinitions] = useState<Definition[]>([])
  const [defsLoading, setDefsLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState<string | null>(null)
  const [editing, setEditing] = useState<Definition | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)

  const loadDefinitions = useCallback(async () => {
    setDefsLoading(true)
    try {
      const data = await apiRequest<{ items: Definition[] }>("/api/v1/badges/definitions")
      setDefinitions(data.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setDefsLoading(false)
    }
  }, [t.common.errorGeneric])

  useEffect(() => {
    loadDefinitions()
  }, [loadDefinitions])

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setFormOpen(true)
  }
  const openEdit = (d: Definition) => {
    setEditing(d)
    setForm({
      code: d.code,
      name: d.name,
      nameAr: d.nameAr,
      description: d.description ?? "",
      descriptionAr: d.descriptionAr ?? "",
      icon: d.icon,
      color: d.color,
      rule: d.rule ?? "MANUAL",
      threshold: d.threshold === null ? "95" : String(d.threshold),
      isActive: d.isActive,
    })
    setFormOpen(true)
  }

  const saveDefinition = async () => {
    try {
      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        nameAr: form.nameAr.trim(),
        description: form.description.trim() || null,
        descriptionAr: form.descriptionAr.trim() || null,
        icon: form.icon.trim() || "🏅",
        color: form.color,
        rule: form.rule === "MANUAL" ? null : form.rule,
        threshold: form.rule === "MANUAL" ? null : Number(form.threshold),
        isActive: form.isActive,
      }
      if (!payload.code || !payload.name || !payload.nameAr) {
        toast.error(t.common.errorGeneric)
        return
      }
      if (editing) {
        await apiRequest(`/api/v1/badges/definitions/${editing.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      } else {
        await apiRequest("/api/v1/badges/definitions", { method: "POST", body: JSON.stringify(payload) })
      }
      toast.success(t.common.saved)
      setFormOpen(false)
      loadDefinitions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  const deleteDefinition = async (d: Definition) => {
    try {
      await apiRequest(`/api/v1/badges/definitions/${d.id}`, { method: "DELETE" })
      toast.success(t.common.saved)
      loadDefinitions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  const runSync = async () => {
    setSyncing(true)
    setSyncResult(null)
    try {
      const res = await apiRequest<{ evaluated: number; created: number }>("/api/v1/badges/sync", { method: "POST" })
      setSyncResult(a.syncResult.replace("{created}", String(res.created)).replace("{evaluated}", String(res.evaluated)))
      loadDefinitions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSyncing(false)
    }
  }

  const ruleLabel = (rule: string | null) =>
    rule === "ATTENDANCE_PCT" ? a.ruleAttendance : rule === "GRADE_AVG" ? a.ruleGrade : rule === "HOMEWORK_ON_TIME" ? a.ruleHomework : rule === "LIBRARY_LOANS" ? a.ruleLibrary : a.ruleManual

  // ------------------------------------------------------------- awarding
  const [awardOpen, setAwardOpen] = useState(false)
  const [classes, setClasses] = useState<ClassOption[]>([])
  const [awardClass, setAwardClass] = useState("none")
  const [students, setStudents] = useState<{ id: string; fullName: string; fullNameAr: string | null; studentNo: string }[]>([])
  const [awardStudent, setAwardStudent] = useState("none")
  const [awardBadge, setAwardBadge] = useState("none")
  const [awardNote, setAwardNote] = useState("")
  const [held, setHeld] = useState<StudentBadgeRow[]>([])

  useEffect(() => {
    if (!awardOpen) return
    apiRequest<ClassOption[]>("/api/v1/classes")
      .then((d) => setClasses(Array.isArray(d) ? d : []))
      .catch(() => setClasses([]))
  }, [awardOpen])

  const loadStudents = useCallback(
    async (classId: string) => {
      setStudents([])
      setAwardStudent("none")
      setHeld([])
      if (classId === "none") return
      try {
        const d = await apiRequest<{ items: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }[] }>(
          `/api/v1/students?classId=${classId}&status=ACTIVE&pageSize=200`,
        )
        setStudents(d.items)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      }
    },
    [t.common.errorGeneric],
  )

  const loadHeld = useCallback(
    async (studentId: string) => {
      setHeld([])
      if (studentId === "none") return
      try {
        const d = await apiRequest<{ items: StudentBadgeRow[] }>(`/api/v1/students/${studentId}/badges`)
        setHeld(d.items)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      }
    },
    [t.common.errorGeneric],
  )

  const award = async () => {
    if (awardStudent === "none" || awardBadge === "none") return
    // C4: a badge given by hand NEEDS a reason — the API refuses without one.
    if (!awardNote.trim()) {
      toast.error(a.reasonRequired)
      return
    }
    try {
      await apiRequest(`/api/v1/students/${awardStudent}/badges`, { method: "POST", body: JSON.stringify({ badgeId: awardBadge, note: awardNote.trim() }) })
      toast.success(t.common.saved)
      setAwardNote("")
      loadHeld(awardStudent)
      loadDefinitions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  const revoke = async (badgeId: string) => {
    if (awardStudent === "none") return
    try {
      await apiRequest(`/api/v1/students/${awardStudent}/badges/${badgeId}`, { method: "DELETE" })
      toast.success(t.common.saved)
      loadHeld(awardStudent)
      loadDefinitions()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  // ------------------------------------------------------------- portfolio
  const [pfClass, setPfClass] = useState("none")
  const [pfStudent, setPfStudent] = useState("none")
  const [pfStudents, setPfStudents] = useState<{ id: string; fullName: string; fullNameAr: string | null; studentNo: string }[]>([])
  const [items, setItems] = useState<PortfolioItem[]>([])
  const [pfLoading, setPfLoading] = useState(false)
  const [pfComment, setPfComment] = useState<Record<string, string>>({})
  const [pfClassesLoaded, setPfClassesLoaded] = useState(false)

  useEffect(() => {
    if (pfClassesLoaded) return
    apiRequest<ClassOption[]>("/api/v1/classes")
      .then((d) => {
        setClasses((prev) => (prev.length > 0 ? prev : Array.isArray(d) ? d : []))
        setPfClassesLoaded(true)
      })
      .catch(() => setPfClassesLoaded(true))
  }, [pfClassesLoaded])

  const loadPfStudents = useCallback(
    async (classId: string) => {
      setPfStudents([])
      setPfStudent("none")
      setItems([])
      if (classId === "none") return
      try {
        const d = await apiRequest<{ items: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }[] }>(
          `/api/v1/students?classId=${classId}&status=ACTIVE&pageSize=200`,
        )
        setPfStudents(d.items)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      }
    },
    [t.common.errorGeneric],
  )

  const loadPortfolio = useCallback(
    async (studentId: string) => {
      setItems([])
      if (studentId === "none") return
      setPfLoading(true)
      try {
        const d = await apiRequest<{ items: PortfolioItem[] }>(`/api/v1/students/${studentId}/portfolio`)
        setItems(d.items)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      } finally {
        setPfLoading(false)
      }
    },
    [t.common.errorGeneric],
  )

  const postPortfolioComment = async (itemId: string) => {
    const body = (pfComment[itemId] ?? "").trim()
    if (!body || pfStudent === "none") return
    try {
      // A portal admin comments (canComment) — students and guardians read.
      await apiRequest(`/api/v1/students/${pfStudent}/portfolio/${itemId}/comments`, { method: "POST", body: JSON.stringify({ body }) })
      toast.success(t.common.saved)
      setPfComment((prev) => ({ ...prev, [itemId]: "" }))
      loadPortfolio(pfStudent)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  const deletePortfolioItem = async (id: string) => {
    try {
      await apiRequest(`/api/v1/students/${pfStudent}/portfolio/${id}`, { method: "DELETE" })
      toast.success(t.common.saved)
      loadPortfolio(pfStudent)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  const studentLabel = (s: { fullName: string; fullNameAr: string | null; studentNo: string }) => `${pick(s.fullName, s.fullNameAr)} · ${s.studentNo}`
  const activeDefinitions = useMemo(() => definitions.filter((d) => d.isActive), [definitions])

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={a.title} subtitle={a.subtitle} />

      <Tabs defaultValue="badges">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="badges">{a.tabBadges}</TabsTrigger>
          <TabsTrigger value="portfolio">{a.tabPortfolio}</TabsTrigger>
        </TabsList>

        {/* ------------------------------------------------ badges tab */}
        <TabsContent value="badges" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-muted-foreground flex-1 text-sm">{a.syncHint}</p>
            {canManageBadges && (
              <>
                <Button variant="outline" onClick={runSync} disabled={syncing} data-testid="badge-sync">
                  {syncing ? a.syncing : a.sync}
                </Button>
                <Button onClick={openCreate} data-testid="badge-new">
                  {a.newBadge}
                </Button>
              </>
            )}
            {canAwardBadges && (
              <Button variant="secondary" onClick={() => setAwardOpen(true)} data-testid="badge-award">
                {a.awardTitle}
              </Button>
            )}
          </div>
          {syncResult && (
            <p className="text-sm text-emerald-600" data-testid="badge-sync-result">
              {syncResult}
            </p>
          )}

          <Card data-testid="badge-definitions">
            <CardContent className="pt-6">
              {defsLoading ? (
                <p className="text-muted-foreground py-6 text-center text-sm">…</p>
              ) : definitions.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center text-sm">{ach.badgesEmpty}</p>
              ) : (
                <div className="space-y-2">
                  {definitions.map((d) => (
                    <div key={d.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                      <span className="text-2xl" style={{ color: d.color }} aria-hidden>
                        {d.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">
                          {pick(d.name, d.nameAr)} <span className="text-muted-foreground font-mono text-xs">{d.code}</span>
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {ruleLabel(d.rule)}
                          {d.rule && d.threshold !== null ? ` ≥ ${d.threshold}` : ""} ·{" "}
                          {a.awardedCount.replace("{n}", String(d._count?.studentBadges ?? 0))}
                        </p>
                      </div>
                      <Badge variant={d.isActive ? "default" : "outline"} className="text-xs font-normal">
                        {d.isActive ? a.active : a.inactive}
                      </Badge>
                      {canManageBadges && (
                        <div className="flex items-center gap-2">
                          <Button variant="outline" size="sm" onClick={() => openEdit(d)}>
                            {a.editBadge}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={d._count !== undefined && d._count.studentBadges > 0}
                            onClick={() => confirm({ title: a.deleteConfirm, onConfirm: () => deleteDefinition(d) })}
                          >
                            {a.delete}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------- portfolio tab */}
        <TabsContent value="portfolio" className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label>{t.attendance.classLabel}</Label>
              <Select
                value={pfClass}
                onValueChange={(v) => {
                  setPfClass(v)
                  loadPfStudents(v)
                }}
              >
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {pick(c.name, c.nameAr)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{a.student}</Label>
              <Select
                value={pfStudent}
                onValueChange={(v) => {
                  setPfStudent(v)
                  loadPortfolio(v)
                }}
                disabled={pfClass === "none"}
              >
                <SelectTrigger className="w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {pfStudents.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {studentLabel(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {pfStudent === "none" ? (
            <p className="text-muted-foreground text-sm">{a.pickStudentFirst}</p>
          ) : (
            <Card data-testid="portfolio-items">
              <CardContent className="pt-6">
                {pfLoading ? (
                  <p className="text-muted-foreground py-6 text-center text-sm">…</p>
                ) : items.length === 0 ? (
                  <p className="text-muted-foreground py-6 text-center text-sm">{a.portfolioEmpty}</p>
                ) : (
                  <div className="space-y-3">
                    {items.map((item) => (
                      <div key={item.id} className="border-b pb-3 last:border-0 last:pb-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="text-xs font-normal">
                            {(ach.kindLabels as Record<string, string>)[item.kind] ?? item.kind}
                          </Badge>
                          <span className="text-sm font-medium">{pick(item.title, item.titleAr)}</span>
                          <span className="text-muted-foreground text-xs" dir="ltr">
                            {item.date.slice(0, 10)}
                          </span>
                          {canDeletePortfolio && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive"
                              onClick={() => confirm({ title: a.itemDeleteConfirm, onConfirm: () => deletePortfolioItem(item.id) })}
                            >
                              {a.delete}
                            </Button>
                          )}
                        </div>
                        {pick(item.description ?? "", item.descriptionAr) && (
                          <p className="text-muted-foreground mt-1 text-sm">{pick(item.description ?? "", item.descriptionAr)}</p>
                        )}
                        {item.hasFile && (
                          <a
                            className="text-primary mt-1 inline-block text-xs underline underline-offset-2"
                            href={`/api/v1/students/${pfStudent}/portfolio/${item.id}/file`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {item.fileName ?? ach.openLink}
                          </a>
                        )}

                        {/* D3 — the comments with who wrote them and when, and a
                            box to add one (a portal admin may comment). */}
                        {(item.comments?.length ?? 0) > 0 && (
                          <div className="mt-2 space-y-1" data-testid={`portfolio-comments-${item.id}`}>
                            {item.comments!.map((c) => (
                              <p key={c.id} className="text-muted-foreground text-xs">
                                <span className="font-medium">{pick(c.authorName, c.authorNameAr)}</span>{" "}
                                <span dir="ltr">· {c.createdAt.slice(0, 10)}</span> — {c.body}
                              </p>
                            ))}
                          </div>
                        )}
                        <div className="mt-2 flex items-center gap-2">
                          <Input
                            value={pfComment[item.id] ?? ""}
                            onChange={(e) => setPfComment((prev) => ({ ...prev, [item.id]: e.target.value }))}
                            placeholder={a.commentPlaceholder}
                            className="h-8 text-xs"
                            data-testid={`portfolio-comment-input-${item.id}`}
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!(pfComment[item.id] ?? "").trim()}
                            onClick={() => postPortfolioComment(item.id)}
                            data-testid={`portfolio-comment-send-${item.id}`}
                          >
                            {a.commentSend}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* ------------------------------------------- badge form dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? a.editBadge : a.newBadge}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>{a.code}</Label>
              <Input dir="ltr" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} disabled={!!editing} />
            </div>
            <div className="space-y-1">
              <Label>{a.icon}</Label>
              <Input value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} maxLength={8} />
            </div>
            <div className="space-y-1">
              <Label>{a.name}</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>{a.nameAr}</Label>
              <Input dir="rtl" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{a.desc}</Label>
              <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{a.descAr}</Label>
              <Textarea rows={2} dir="rtl" value={form.descriptionAr} onChange={(e) => setForm({ ...form, descriptionAr: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>{a.rule}</Label>
              <Select value={form.rule} onValueChange={(v) => setForm({ ...form, rule: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MANUAL">{a.ruleManual}</SelectItem>
                  {RULES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ruleLabel(r)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{a.threshold}</Label>
              <Input
                type="number"
                min={1}
                value={form.threshold}
                onChange={(e) => setForm({ ...form, threshold: e.target.value })}
                disabled={form.rule === "MANUAL"}
              />
              <p className="text-muted-foreground text-xs">{a.thresholdHint}</p>
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} id="badge-active" />
              <Label htmlFor="badge-active">{form.isActive ? a.active : a.inactive}</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              {a.cancel}
            </Button>
            <Button onClick={saveDefinition}>{a.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ------------------------------------------- award dialog */}
      <Dialog open={awardOpen} onOpenChange={setAwardOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{a.awardTitle}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>{t.attendance.classLabel}</Label>
              <Select
                value={awardClass}
                onValueChange={(v) => {
                  setAwardClass(v)
                  loadStudents(v)
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {pick(c.name, c.nameAr)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{a.student}</Label>
              <Select
                value={awardStudent}
                onValueChange={(v) => {
                  setAwardStudent(v)
                  loadHeld(v)
                }}
                disabled={awardClass === "none"}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {studentLabel(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{a.badge}</Label>
              <Select value={awardBadge} onValueChange={setAwardBadge}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {activeDefinitions.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.icon} {pick(d.name, d.nameAr)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{a.note}</Label>
              <Input required value={awardNote} onChange={(e) => setAwardNote(e.target.value)} placeholder={a.notePlaceholder} data-testid="badge-award-reason" />
            </div>
            <Button onClick={award} disabled={awardStudent === "none" || awardBadge === "none" || !awardNote.trim()} data-testid="badge-award-confirm">
              {a.award}
            </Button>

            {held.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <p className="text-muted-foreground text-xs">
                  {pick(students.find((s) => s.id === awardStudent)?.fullName ?? "", students.find((s) => s.id === awardStudent)?.fullNameAr)}
                </p>
                {held.map((h) => (
                  <div key={h.id} className="flex items-center gap-2 text-sm" data-testid={`badge-held-${h.badge.id}`}>
                    <span aria-hidden>{h.badge.icon}</span>
                    <span className="font-medium">{pick(h.badge.name, h.badge.nameAr)}</span>
                    <span className="text-muted-foreground text-xs" dir="ltr">
                      {h.awardedAt.slice(0, 10)}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => confirm({ title: a.revokeConfirm, onConfirm: () => revoke(h.badge.id) })}
                    >
                      {a.revoke}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </div>
  )
}
