"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, Trash2, Star, X } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { formatDate } from "@/lib/utils"

interface Term {
  id: string
  name: string
  nameAr: string
  startDate: string
  endDate: string
  isActive: boolean
}
interface Year {
  id: string
  name: string
  nameAr: string
  startDate: string
  endDate: string
  isActive: boolean
  terms: Term[]
  _count: { classes: number }
}
interface Subject {
  id: string
  code: string
  name: string
  nameAr: string
  weeklyHours: number
  isActive: boolean
  _count: { classSubjects: number }
}
interface ClassRow {
  id: string
  name: string
  nameAr: string
  section: string
  capacity: number
  gradeLevel: { level: number; name: string; nameAr: string }
  homeroomTeacher: { id: string; fullName: string; fullNameAr: string } | null
  classSubjects: { id: string; subject: { id: string; name: string; nameAr: string; code: string }; teacher: { id: string; fullName: string; fullNameAr: string } | null }[]
  timetable: { id: string; dayOfWeek: number; startTime: string; endTime: string; room: string | null; classSubject: { subject: { name: string; nameAr: string } } }[]
  _count: { enrollments: number }
}

export function AcademicsClient({
  initialYears,
  initialSubjects,
  initialClasses,
  teachers,
  canManage,
}: {
  initialYears: Year[]
  initialSubjects: Subject[]
  initialClasses: ClassRow[]
  teachers: { id: string; fullName: string; fullNameAr: string }[]
  canManage: boolean
}) {
  const t = useT()
  const a = t.academics
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [years, setYears] = useState(initialYears)
  const [subjects, setSubjects] = useState(initialSubjects)
  const [classes, setClasses] = useState(initialClasses)

  const [yearDialog, setYearDialog] = useState(false)
  const [termYearId, setTermYearId] = useState<string | null>(null)
  const [subjectDialog, setSubjectDialog] = useState(false)
  const [classDialog, setClassDialog] = useState(false)
  const [assignClass, setAssignClass] = useState<ClassRow | null>(null)
  const [saving, setSaving] = useState(false)

  const [yearForm, setYearForm] = useState({ name: "", nameAr: "", startDate: "", endDate: "", isActive: false })
  const [termForm, setTermForm] = useState({ name: "", nameAr: "", startDate: "", endDate: "", isActive: false })
  const [subjectForm, setSubjectForm] = useState({ code: "", name: "", nameAr: "", weeklyHours: 2 })
  const [classForm, setClassForm] = useState({ gradeLevelId: "", section: "A", capacity: 30, homeroomTeacherId: "" })
  const [assignForm, setAssignForm] = useState({ subjectId: "", teacherId: "" })

  const gradeLevels = Array.from(new Set(initialClasses.map((c) => c.gradeLevel.level))).sort()

  const refreshClasses = useCallback(async () => {
    const data = await apiRequest<ClassRow[]>("/api/v1/classes")
    setClasses(data)
  }, [])

  async function createYear(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/academic-years", { method: "POST", body: JSON.stringify(yearForm) })
      toast.success(a.saved)
      setYearDialog(false)
      setYears(await apiRequest<Year[]>("/api/v1/academic-years"))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function activateYear(id: string) {
    try {
      await apiRequest(`/api/v1/academic-years/${id}`, { method: "PUT", body: JSON.stringify({ isActive: true }) })
      toast.success(a.saved)
      setYears(await apiRequest<Year[]>("/api/v1/academic-years"))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  async function createTerm(e: React.FormEvent) {
    e.preventDefault()
    if (!termYearId) return
    setSaving(true)
    try {
      await apiRequest("/api/v1/terms", { method: "POST", body: JSON.stringify({ ...termForm, academicYearId: termYearId }) })
      toast.success(a.saved)
      setTermYearId(null)
      setYears(await apiRequest<Year[]>("/api/v1/academic-years"))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function activateTerm(term: Term) {
    try {
      await apiRequest(`/api/v1/terms?id=${term.id}`, { method: "PUT", body: JSON.stringify({ isActive: true }) })
      toast.success(a.saved)
      setYears(await apiRequest<Year[]>("/api/v1/academic-years"))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  async function createSubject(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/subjects", { method: "POST", body: JSON.stringify(subjectForm) })
      toast.success(a.saved)
      setSubjectDialog(false)
      setSubjectForm({ code: "", name: "", nameAr: "", weeklyHours: 2 })
      const [subs] = await Promise.all([apiRequest<Subject[]>("/api/v1/subjects")])
      setSubjects(subs)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function deleteSubject(s: Subject) {
    confirm({
      title: t.common.confirmDelete,
      description: s.name,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/subjects?id=${s.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          setSubjects(await apiRequest<Subject[]>("/api/v1/subjects"))
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  async function createClass(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/classes", { method: "POST", body: JSON.stringify(classForm) })
      toast.success(a.saved)
      setClassDialog(false)
      await refreshClasses()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function assignSubject(e: React.FormEvent) {
    e.preventDefault()
    if (!assignClass) return
    setSaving(true)
    try {
      await apiRequest(`/api/v1/classes/${assignClass.id}/subjects`, {
        method: "POST",
        body: JSON.stringify({ classRoomId: assignClass.id, subjectId: assignForm.subjectId, teacherId: assignForm.teacherId }),
      })
      toast.success(a.saved)
      setAssignClass(null)
      await refreshClasses()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function unassignSubject(classRoomId: string, classSubjectId: string) {
    try {
      await apiRequest(`/api/v1/classes/${classRoomId}/subjects?id=${classSubjectId}`, { method: "DELETE" })
      toast.success(t.common.deleted)
      await refreshClasses()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  const days = locale === "ar" ? ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"] : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

  return (
    <div>
      <PageHeader title={a.title} subtitle={a.subtitle} />

      <Tabs defaultValue="years">
        <TabsList>
          <TabsTrigger value="years">{a.years}</TabsTrigger>
          <TabsTrigger value="classes">{a.classes}</TabsTrigger>
          <TabsTrigger value="subjects">{a.subjects}</TabsTrigger>
        </TabsList>

        {/* ------------------------------------------------ years & terms */}
        <TabsContent value="years" className="space-y-4">
          {canManage && (
            <Button
              onClick={() => {
                setYearForm({ name: `${new Date().getFullYear() + 1}-${new Date().getFullYear() + 2}`, nameAr: "", startDate: "", endDate: "", isActive: false })
                setYearDialog(true)
              }}
            >
              <Plus className="size-4" /> {a.addYear}
            </Button>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            {years.map((y) => (
              <Card key={y.id}>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold" dir="ltr">
                        {y.name}
                      </div>
                      <div className="text-muted-foreground text-xs">
                        {formatDate(y.startDate, locale)} → {formatDate(y.endDate, locale)} · {y._count.classes} {a.classes.toLowerCase()}
                      </div>
                    </div>
                    {y.isActive ? (
                      <Badge variant="success">{t.common.active}</Badge>
                    ) : (
                      canManage && (
                        <Button size="sm" variant="outline" onClick={() => activateYear(y.id)}>
                          {a.setActive}
                        </Button>
                      )
                    )}
                  </div>
                  <div className="space-y-1.5 border-t pt-2">
                    {y.terms.map((term) => (
                      <div key={term.id} className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-sm">
                        <div>
                          <span className="font-medium">{locale === "ar" ? term.nameAr : term.name}</span>
                          <span className="text-muted-foreground ms-2 text-xs" dir="ltr">
                            {formatDate(term.startDate, locale)} → {formatDate(term.endDate, locale)}
                          </span>
                        </div>
                        {term.isActive ? (
                          <Badge variant="success">{t.common.active}</Badge>
                        ) : (
                          canManage && (
                            <Button size="sm" variant="ghost" onClick={() => activateTerm(term)} aria-label={a.setActive}>
                              <Star className="size-3.5" />
                            </Button>
                          )
                        )}
                      </div>
                    ))}
                    {canManage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="w-full"
                        onClick={() => {
                          setTermForm({ name: `Term ${y.terms.length + 1}`, nameAr: `الدور ${y.terms.length + 1}`, startDate: "", endDate: "", isActive: false })
                          setTermYearId(y.id)
                        }}
                      >
                        <Plus className="size-3.5" /> {a.addTerm}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* ------------------------------------------------ classes */}
        <TabsContent value="classes" className="space-y-4">
          {canManage && (
            <Button
              onClick={() => {
                setClassForm({ gradeLevelId: "", section: "A", capacity: 30, homeroomTeacherId: "" })
                setClassDialog(true)
              }}
            >
              <Plus className="size-4" /> {a.addClass}
            </Button>
          )}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {classes.map((c) => (
              <Card key={c.id}>
                <CardContent className="space-y-2.5">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-semibold">{locale === "ar" ? c.nameAr : c.name}</div>
                      <div className="text-muted-foreground text-xs">
                        {c._count.enrollments}/{c.capacity} {t.students.title.toLowerCase()}
                      </div>
                    </div>
                    <Badge variant="secondary">{c.gradeLevel.level}</Badge>
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {a.homeroomTeacher}: {c.homeroomTeacher ? (locale === "ar" ? c.homeroomTeacher.fullNameAr : c.homeroomTeacher.fullName) : "—"}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {c.classSubjects.map((cs) => (
                      <span key={cs.id} className="bg-secondary text-secondary-foreground inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]">
                        {locale === "ar" ? cs.subject.nameAr : cs.subject.name}
                        {cs.teacher && <span className="opacity-60">· {locale === "ar" ? cs.teacher.fullNameAr : cs.teacher.fullName}</span>}
                        {canManage && (
                          <button onClick={() => unassignSubject(c.id, cs.id)} className="opacity-50 hover:opacity-100" aria-label={t.common.delete}>
                            <X className="size-3" />
                          </button>
                        )}
                      </span>
                    ))}
                    {c.classSubjects.length === 0 && <span className="text-muted-foreground text-[11px]">{t.common.none}</span>}
                  </div>
                  {canManage && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      onClick={() => {
                        setAssignClass(c)
                        setAssignForm({ subjectId: "", teacherId: "" })
                      }}
                    >
                      <Plus className="size-3.5" /> {a.assignSubject}
                    </Button>
                  )}
                  {c.timetable.length > 0 && (
                    <details className="border-t pt-2">
                      <summary className="text-muted-foreground cursor-pointer text-xs">{a.timetable}</summary>
                      <div className="mt-1.5 space-y-1">
                        {c.timetable.map((slot) => (
                          <div key={slot.id} className="flex justify-between text-[11px]" dir="ltr">
                            <span className="text-muted-foreground">
                              {days[slot.dayOfWeek % 7]} {slot.startTime}–{slot.endTime}
                            </span>
                            <span className="font-medium">{locale === "ar" ? slot.classSubject.subject.nameAr : slot.classSubject.subject.name}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </CardContent>
              </Card>
            ))}
            {classes.length === 0 && <p className="text-muted-foreground md:col-span-3">{a.noClasses}</p>}
          </div>
        </TabsContent>

        {/* ------------------------------------------------ subjects */}
        <TabsContent value="subjects" className="space-y-4">
          {canManage && (
            <Button onClick={() => setSubjectDialog(true)}>
              <Plus className="size-4" /> {a.addSubject}
            </Button>
          )}
          <Card className="py-0">
            <CardContent className="py-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.code}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{t.common.name}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.weeklyHours}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{a.classes}</th>
                    <th className="w-16 px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/40 border-b last:border-0">
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-xs" dir="ltr">
                          {s.code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {locale === "ar" ? s.nameAr : s.name} {!s.isActive && <Badge variant="secondary">{t.common.inactive}</Badge>}
                      </td>
                      <td className="px-3 py-2.5">{s.weeklyHours}</td>
                      <td className="px-3 py-2.5">{s._count.classSubjects}</td>
                      <td className="px-3 py-2.5">
                        {canManage && (
                          <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => deleteSubject(s)}>
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* dialogs */}
      <Dialog open={yearDialog} onOpenChange={setYearDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.addYear}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createYear} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{a.year} (2026-2027)</Label>
              <Input required dir="ltr" value={yearForm.name} onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{a.startDate}</Label>
                <Input required type="date" dir="ltr" value={yearForm.startDate} onChange={(e) => setYearForm({ ...yearForm, startDate: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.endDate}</Label>
                <Input required type="date" dir="ltr" value={yearForm.endDate} onChange={(e) => setYearForm({ ...yearForm, endDate: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setYearDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!termYearId} onOpenChange={(o) => !o && setTermYearId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.addTerm}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createTerm} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t.common.name}</Label>
                <Input required value={termForm.name} onChange={(e) => setTermForm({ ...termForm, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.term} (AR)</Label>
                <Input dir="rtl" value={termForm.nameAr} onChange={(e) => setTermForm({ ...termForm, nameAr: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.startDate}</Label>
                <Input required type="date" dir="ltr" value={termForm.startDate} onChange={(e) => setTermForm({ ...termForm, startDate: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.endDate}</Label>
                <Input required type="date" dir="ltr" value={termForm.endDate} onChange={(e) => setTermForm({ ...termForm, endDate: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTermYearId(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={subjectDialog} onOpenChange={setSubjectDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.addSubject}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createSubject} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{a.code}</Label>
                <Input required dir="ltr" value={subjectForm.code} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.weeklyHours}</Label>
                <Input type="number" min={1} max={20} dir="ltr" value={subjectForm.weeklyHours} onChange={(e) => setSubjectForm({ ...subjectForm, weeklyHours: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label>{t.common.name} (EN)</Label>
                <Input required dir="ltr" value={subjectForm.name} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{t.common.name} (AR)</Label>
                <Input required dir="rtl" value={subjectForm.nameAr} onChange={(e) => setSubjectForm({ ...subjectForm, nameAr: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSubjectDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={classDialog} onOpenChange={setClassDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.addClass}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createClass} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{a.gradeLevel}</Label>
                <Select value={classForm.gradeLevelId} onValueChange={(v) => setClassForm({ ...classForm, gradeLevelId: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.common.select} />
                  </SelectTrigger>
                  <SelectContent>
                    {gradeLevels.map((lvl) => {
                      const gl = initialClasses.find((c) => c.gradeLevel.level === lvl)?.gradeLevel
                      return (
                        <SelectItem key={lvl} value={gl?.name ?? String(lvl)}>
                          {locale === "ar" ? gl?.nameAr ?? lvl : gl?.name ?? lvl}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{a.section}</Label>
                <Input required maxLength={5} value={classForm.section} onChange={(e) => setClassForm({ ...classForm, section: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.capacity}</Label>
                <Input type="number" min={5} max={60} dir="ltr" value={classForm.capacity} onChange={(e) => setClassForm({ ...classForm, capacity: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label>{a.homeroomTeacher}</Label>
                <Select value={classForm.homeroomTeacherId || "none"} onValueChange={(v) => setClassForm({ ...classForm, homeroomTeacherId: v === "none" ? "" : v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t.common.none}</SelectItem>
                    {teachers.map((tc) => (
                      <SelectItem key={tc.id} value={tc.id}>
                        {locale === "ar" ? tc.fullNameAr : tc.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setClassDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!assignClass} onOpenChange={(o) => !o && setAssignClass(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.assignSubject}</DialogTitle>
          </DialogHeader>
          <form onSubmit={assignSubject} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{a.subjects}</Label>
              <Select value={assignForm.subjectId} onValueChange={(v) => setAssignForm({ ...assignForm, subjectId: v })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  {subjects
                    .filter((s) => s.isActive)
                    .map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {locale === "ar" ? s.nameAr : s.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{a.teacher}</Label>
              <Select value={assignForm.teacherId || "none"} onValueChange={(v) => setAssignForm({ ...assignForm, teacherId: v === "none" ? "" : v })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t.common.none}</SelectItem>
                  {teachers.map((tc) => (
                    <SelectItem key={tc.id} value={tc.id}>
                      {locale === "ar" ? tc.fullNameAr : tc.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAssignClass(null)}>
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
