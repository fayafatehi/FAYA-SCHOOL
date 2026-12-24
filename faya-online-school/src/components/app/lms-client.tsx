"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { BookOpen, FileQuestion, GraduationCap, LineChart, ScrollText } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { PracticeSwitch } from "@/components/app/practice-switch"
import { apiRequest } from "@/components/app/api-client"
import { ExamsManager, ReportCardsTab, AnalyticsTab } from "@/components/app/lms-exams-client"

export interface RefOption {
  id: string
  name: string
  nameAr: string | null
}

interface CourseItem {
  id: string
  title: string
  titleAr: string | null
  description: string | null
  status: string
  classRoom: { id: string; name: string; nameAr: string | null } | null
  subject: { id: string; name: string; nameAr: string | null }
  teacherName: string | null
  lessonCount: number
}

interface LessonItem {
  id: string
  title: string
  titleAr: string | null
  content: string | null
  videoUrl: string | null
  materialUrl: string | null
  orderIndex: number
  completed?: boolean | null
}

interface QuestionItem {
  id: string
  type: string
  text: string
  textAr: string | null
  options: string[]
  correctAnswer: string | null
  points: number
  difficulty: string | null
  practiceAllowed: boolean
  usedInExam: boolean
  subject: { id: string; name: string; nameAr: string | null } | null
}

function refName(locale: string, item: { name: string; nameAr: string | null } | null | undefined): string {
  if (!item) return "—"
  return locale === "ar" && item.nameAr ? item.nameAr : item.name
}

function titleName(locale: string, item: { title: string; titleAr: string | null }): string {
  return locale === "ar" && item.titleAr ? item.titleAr : item.title
}

/** Phase 6 admin: courses, question bank, exams & grading, report cards, analytics. */
export function LmsClient({
  classes,
  subjects,
  terms,
  canManage,
  canManageExams,
  canGrade,
  canManageGrades,
}: {
  classes: RefOption[]
  subjects: RefOption[]
  terms: (RefOption & { isActive: boolean })[]
  canManage: boolean
  canManageExams: boolean
  canGrade: boolean
  canManageGrades: boolean
}) {
  const t = useT()
  const a = t.lmsAdmin
  const { locale } = useLocale()
  const confirm = useConfirm()

  const [courses, setCourses] = useState<CourseItem[]>([])
  const [loading, setLoading] = useState(true)

  const loadCourses = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: CourseItem[] }>("/api/v1/courses")
      setCourses(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCourses()
  }, [loadCourses])

  return (
    <div className="space-y-6" data-testid="lms-admin">
      <PageHeader title={a.title} subtitle={a.description} />
      <Tabs defaultValue="courses">
        <TabsList className="flex-wrap">
          <TabsTrigger value="courses"><BookOpen className="size-4" /> {a.tabCourses}</TabsTrigger>
          <TabsTrigger value="exams"><GraduationCap className="size-4" /> {a.tabExams}</TabsTrigger>
          {canManageExams && (
            <TabsTrigger value="questions"><FileQuestion className="size-4" /> {a.tabQuestions}</TabsTrigger>
          )}
          {(canGrade || canManageGrades) && (
            <TabsTrigger value="reports"><ScrollText className="size-4" /> {a.tabReports}</TabsTrigger>
          )}
          {canManageGrades && (
            <TabsTrigger value="analytics"><LineChart className="size-4" /> {a.tabAnalytics}</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="courses">
          <CoursesTab
            courses={courses}
            loading={loading}
            reload={loadCourses}
            classes={classes}
            subjects={subjects}
            canManage={canManage}
            locale={locale}
            confirm={confirm}
          />
        </TabsContent>

        <TabsContent value="exams">
          <ExamsManager classes={classes} subjects={subjects} terms={terms} canManage={canManageExams} canGrade={canGrade} />
        </TabsContent>

        {canManageExams && (
          <TabsContent value="questions">
            <QuestionBankTab subjects={subjects} locale={locale} confirm={confirm} />
          </TabsContent>
        )}

        {(canGrade || canManageGrades) && (
          <TabsContent value="reports">
            <ReportCardsTab classes={classes} terms={terms} canManageGrades={canManageGrades} />
          </TabsContent>
        )}

        {canManageGrades && (
          <TabsContent value="analytics">
            <AnalyticsTab classes={classes} terms={terms} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Courses + lessons
// ---------------------------------------------------------------------------

function CoursesTab({
  courses,
  loading,
  reload,
  classes,
  subjects,
  canManage,
  locale,
  confirm,
}: {
  courses: CourseItem[]
  loading: boolean
  reload: () => Promise<void>
  classes: RefOption[]
  subjects: RefOption[]
  canManage: boolean
  locale: string
  confirm: ReturnType<typeof useConfirm>
}) {
  const t = useT()
  const a = t.lmsAdmin
  const lms = t.lms
  const [openId, setOpenId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; course?: CourseItem } | null>(null)
  const [form, setForm] = useState({ title: "", titleAr: "", description: "", classRoomId: "", subjectId: "", status: "DRAFT" })

  const openCreate = () => {
    setForm({ title: "", titleAr: "", description: "", classRoomId: "", subjectId: subjects[0]?.id ?? "", status: "DRAFT" })
    setDialog({ mode: "create" })
  }
  const openEdit = (c: CourseItem) => {
    setForm({
      title: c.title,
      titleAr: c.titleAr ?? "",
      description: c.description ?? "",
      classRoomId: c.classRoom?.id ?? "",
      subjectId: c.subject.id,
      status: c.status,
    })
    setDialog({ mode: "edit", course: c })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      title: form.title,
      titleAr: form.titleAr || undefined,
      description: form.description || undefined,
      classRoomId: form.classRoomId || undefined,
      subjectId: form.subjectId,
      status: form.status,
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest("/api/v1/courses", { method: "POST", body: JSON.stringify(payload) })
        toast.success(lms.saved)
      } else if (dialog.course) {
        await apiRequest(`/api/v1/courses/${dialog.course.id}`, { method: "PATCH", body: JSON.stringify(payload) })
        toast.success(lms.saved)
      }
      setDialog(null)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (c: CourseItem) => {
    confirm.confirm({
      title: lms.deleteCourse,
      description: lms.confirmDelete,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/courses/${c.id}`, { method: "DELETE" })
          toast.success(lms.saved)
          setOpenId(null)
          await reload()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const setStatus = async (c: CourseItem, status: "PUBLISHED" | "DRAFT") => {
    try {
      await apiRequest(`/api/v1/courses/${c.id}`, { method: "PATCH", body: JSON.stringify({ status }) })
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4" data-testid="lms-courses">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={openCreate}>+ {lms.newCourse}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : courses.length === 0 ? (
        <p className="text-muted-foreground text-sm">{lms.noCourses}</p>
      ) : (
        <div className="space-y-3">
          {courses.map((c) => (
            <Card key={c.id}>
              <CardContent className="space-y-3 px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold">{titleName(locale, c)}</h4>
                    <p className="text-muted-foreground text-xs">
                      {refName(locale, c.subject)}
                      {c.classRoom ? ` · ${refName(locale, c.classRoom)}` : ""}
                      {c.teacherName ? ` · ${c.teacherName}` : ""} · <span dir="ltr">{c.lessonCount}</span> {lms.lessons}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={c.status === "PUBLISHED" ? "success" : "secondary"}>
                      {c.status === "PUBLISHED" ? lms.statusPublished : lms.statusDraft}
                    </Badge>
                    <Button size="sm" variant="outline" onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                      {lms.lessons}
                    </Button>
                    {canManage && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => openEdit(c)}>
                          {t.common.edit}
                        </Button>
                        {c.status === "PUBLISHED" ? (
                          <Button size="sm" variant="ghost" onClick={() => setStatus(c, "DRAFT")}>
                            {lms.unpublish}
                          </Button>
                        ) : (
                          <Button size="sm" onClick={() => setStatus(c, "PUBLISHED")}>
                            {lms.publish}
                          </Button>
                        )}
                        <Button size="sm" variant="destructive" onClick={() => remove(c)}>
                          {t.common.delete}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {openId === c.id && <LessonsEditor courseId={c.id} canManage={canManage} />}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? lms.newCourse : lms.editCourse}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{lms.courseTitle}</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{lms.courseTitleAr}</Label>
              <Input dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{lms.description}</Label>
              <Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{lms.classOptional}</Label>
                <Select value={form.classRoomId || "none"} onValueChange={(v) => setForm({ ...form, classRoomId: v === "none" ? "" : v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">—</SelectItem>
                    {classes.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{refName(locale, c)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>{t.grades.selectSubject}</Label>
                <Select value={form.subjectId} onValueChange={(v) => setForm({ ...form, subjectId: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{refName(locale, s)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{t.common.status}</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="DRAFT">{lms.statusDraft}</SelectItem>
                  <SelectItem value="PUBLISHED">{lms.statusPublished}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.title || !form.subjectId}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

function LessonsEditor({ courseId, canManage }: { courseId: string; canManage: boolean }) {
  const t = useT()
  const lms = t.lms
  const { locale } = useLocale()
  const confirm = useConfirm()
  const [lessons, setLessons] = useState<LessonItem[]>([])
  const [loading, setLoading] = useState(true)
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; lesson?: LessonItem } | null>(null)
  const [form, setForm] = useState({ title: "", titleAr: "", content: "", videoUrl: "", materialUrl: "", orderIndex: 0 })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: LessonItem[] }>(`/api/v1/courses/${courseId}/lessons`)
      setLessons(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [courseId])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = () => {
    setForm({ title: "", titleAr: "", content: "", videoUrl: "", materialUrl: "", orderIndex: lessons.length })
    setDialog({ mode: "create" })
  }
  const openEdit = (l: LessonItem) => {
    setForm({
      title: l.title,
      titleAr: l.titleAr ?? "",
      content: l.content ?? "",
      videoUrl: l.videoUrl ?? "",
      materialUrl: l.materialUrl ?? "",
      orderIndex: l.orderIndex,
    })
    setDialog({ mode: "edit", lesson: l })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      title: form.title,
      titleAr: form.titleAr || undefined,
      content: form.content || undefined,
      videoUrl: form.videoUrl || undefined,
      materialUrl: form.materialUrl || undefined,
      orderIndex: form.orderIndex,
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest(`/api/v1/courses/${courseId}/lessons`, { method: "POST", body: JSON.stringify(payload) })
      } else if (dialog.lesson) {
        await apiRequest(`/api/v1/lessons/${dialog.lesson.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      }
      toast.success(lms.saved)
      setDialog(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (l: LessonItem) => {
    confirm.confirm({
      title: lms.deleteLesson,
      description: l.title,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/lessons/${l.id}`, { method: "DELETE" })
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  if (loading) return <p className="text-muted-foreground text-sm">…</p>

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
      {lessons.length === 0 ? <p className="text-muted-foreground text-sm">{lms.noLessons}</p> : (
        lessons.map((l, i) => (
          <div key={l.id} className="flex items-center justify-between gap-2 rounded border bg-background px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium"><span dir="ltr">{i + 1}.</span> {titleName(locale, l)}</p>
              {(l.videoUrl || l.materialUrl) && (
                <p className="text-muted-foreground truncate text-xs" dir="ltr">{l.videoUrl ?? l.materialUrl}</p>
              )}
            </div>
            {canManage && (
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="outline" onClick={() => openEdit(l)}>{t.common.edit}</Button>
                <Button size="sm" variant="destructive" onClick={() => remove(l)}>{t.common.delete}</Button>
              </div>
            )}
          </div>
        ))
      )}
      {canManage && (
        <Button size="sm" variant="outline" onClick={openCreate}>+ {lms.addLesson}</Button>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? lms.addLesson : lms.editLesson}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{lms.lessonTitle}</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{lms.lessonTitleAr}</Label>
              <Input dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{lms.lessonContent}</Label>
              <Textarea rows={5} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{lms.videoUrl}</Label>
                <Input dir="ltr" value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{lms.materialUrl}</Label>
                <Input dir="ltr" value={form.materialUrl} onChange={(e) => setForm({ ...form, materialUrl: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{lms.order}</Label>
              <Input type="number" min={0} value={form.orderIndex} onChange={(e) => setForm({ ...form, orderIndex: Number(e.target.value) })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.title}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Question bank
// ---------------------------------------------------------------------------

function QuestionBankTab({ subjects, locale, confirm }: { subjects: RefOption[]; locale: string; confirm: ReturnType<typeof useConfirm> }) {
  const t = useT()
  const a = t.lmsAdmin
  const [items, setItems] = useState<QuestionItem[]>([])
  const [typeFilter, setTypeFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; q?: QuestionItem } | null>(null)
  const [form, setForm] = useState({
    type: "MCQ",
    text: "",
    textAr: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    modelAnswer: "",
    points: 1,
    difficulty: "EASY",
    subjectId: "",
  })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ pageSize: "50" })
      if (typeFilter !== "all") params.set("type", typeFilter)
      if (search.trim()) params.set("search", search.trim())
      const data = await apiRequest<{ items: QuestionItem[] }>(`/api/v1/question-bank?${params.toString()}`)
      setItems(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [typeFilter, search])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = () => {
    setForm({ type: "MCQ", text: "", textAr: "", options: ["", "", "", ""], correctIndex: 0, modelAnswer: "", points: 1, difficulty: "EASY", subjectId: "" })
    setDialog({ mode: "create" })
  }
  const openEdit = (q: QuestionItem) => {
    setForm({
      type: q.type,
      text: q.text,
      textAr: q.textAr ?? "",
      options: q.type === "MCQ" || q.type === "TRUE_FALSE" ? [...q.options, "", "", "", ""].slice(0, Math.max(4, q.options.length)) : ["", "", "", ""],
      correctIndex: q.type === "MCQ" || q.type === "TRUE_FALSE" ? Number(q.correctAnswer ?? 0) : 0,
      modelAnswer: (q.type === "SHORT_ANSWER" ? q.correctAnswer : "") ?? "",
      points: q.points,
      difficulty: q.difficulty ?? "EASY",
      subjectId: q.subject?.id ?? "",
    })
    setDialog({ mode: "edit", q })
  }

  const save = async () => {
    if (!dialog) return
    const isChoice = form.type === "MCQ" || form.type === "TRUE_FALSE"
    const payload: Record<string, unknown> = {
      type: form.type,
      text: form.text,
      textAr: form.textAr || null,
      points: form.points,
      difficulty: form.difficulty,
      subjectId: form.subjectId || null,
    }
    if (isChoice) {
      const opts = form.options.map((o) => o.trim()).filter(Boolean)
      payload.options = opts
      payload.correctAnswer = String(form.correctIndex)
    } else if (form.type === "SHORT_ANSWER") {
      payload.correctAnswer = form.modelAnswer
    } else {
      payload.correctAnswer = null
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest("/api/v1/question-bank", { method: "POST", body: JSON.stringify(payload) })
      } else if (dialog.q) {
        await apiRequest(`/api/v1/question-bank/${dialog.q.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      }
      toast.success(t.lms.saved)
      setDialog(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (q: QuestionItem) => {
    confirm.confirm({
      title: a.qbDelete,
      description: q.text,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/question-bank/${q.id}`, { method: "DELETE" })
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const isChoice = form.type === "MCQ" || form.type === "TRUE_FALSE"

  return (
    <div className="space-y-4" data-testid="lms-question-bank">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label>{a.qbType}</Label>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                <SelectItem value="MCQ">MCQ</SelectItem>
                <SelectItem value="TRUE_FALSE">True / False</SelectItem>
                <SelectItem value="SHORT_ANSWER">Short answer</SelectItem>
                <SelectItem value="ESSAY">Essay</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>{t.common.search}</Label>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
          </div>
        </div>
        <Button onClick={openCreate}>+ {a.qbNew}</Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{a.qbEmpty}</p>
      ) : (
        <div className="space-y-2">
          {items.map((q) => (
            <Card key={q.id}>
              <CardContent className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{q.text}</p>
                  {q.textAr ? <p className="text-muted-foreground text-sm" dir="rtl">{q.textAr}</p> : null}
                  <p className="text-muted-foreground mt-1 flex flex-wrap gap-2 text-xs">
                    <Badge variant="secondary">{q.type}</Badge>
                    <span dir="ltr">{q.points} pt</span>
                    {q.difficulty ? <span>{q.difficulty}</span> : null}
                    {q.subject ? <span>{refName(locale, q.subject)}</span> : null}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {q.type === "MCQ" && <PracticeSwitch question={q} onChanged={() => void load()} />}
                  <Button size="sm" variant="outline" onClick={() => openEdit(q)}>{t.common.edit}</Button>
                  <Button size="sm" variant="destructive" onClick={() => remove(q)}>{t.common.delete}</Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? a.qbNew : a.qbEdit}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5">
                <Label>{a.qbType}</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MCQ">MCQ</SelectItem>
                    <SelectItem value="TRUE_FALSE">True / False</SelectItem>
                    <SelectItem value="SHORT_ANSWER">Short answer</SelectItem>
                    <SelectItem value="ESSAY">Essay</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>{a.qbPoints}</Label>
                <Input type="number" min={1} value={form.points} onChange={(e) => setForm({ ...form, points: Number(e.target.value) })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{a.qbDifficulty}</Label>
                <Select value={form.difficulty} onValueChange={(v) => setForm({ ...form, difficulty: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EASY">{a.qbEasy}</SelectItem>
                    <SelectItem value="MEDIUM">{a.qbMedium}</SelectItem>
                    <SelectItem value="HARD">{a.qbHard}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{a.qbText}</Label>
              <Input value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{a.qbTextAr}</Label>
              <Input dir="rtl" value={form.textAr} onChange={(e) => setForm({ ...form, textAr: e.target.value })} />
            </div>
            {isChoice && (
              <div className="grid gap-2">
                <Label>{a.qbOptions}</Label>
                {form.options.map((opt, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correct"
                      checked={form.correctIndex === i}
                      onChange={() => setForm({ ...form, correctIndex: i })}
                      className="size-4"
                      aria-label={a.qbCorrect}
                    />
                    <Input
                      value={opt}
                      onChange={(e) => {
                        const next = [...form.options]
                        next[i] = e.target.value
                        setForm({ ...form, options: next })
                      }}
                      placeholder={`${i + 1}`}
                    />
                  </div>
                ))}
                <p className="text-muted-foreground text-xs">{a.qbCorrectHint}</p>
              </div>
            )}
            {form.type === "SHORT_ANSWER" && (
              <div className="grid gap-1.5">
                <Label>{a.qbModelAnswer}</Label>
                <Input value={form.modelAnswer} onChange={(e) => setForm({ ...form, modelAnswer: e.target.value })} />
              </div>
            )}
            <div className="grid gap-1.5">
              <Label>{t.grades.selectSubject}</Label>
              <Select value={form.subjectId || "none"} onValueChange={(v) => setForm({ ...form, subjectId: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{refName(locale, s)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.text}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

