"use client"

import { useState } from "react"
import { ExternalLink, FileText, Layers, Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { useConfirm } from "@/components/app/confirm"
import {
  bi,
  fetchClassDetails,
  listOf,
  timeLabel,
  type ClassDetail,
  type CourseItem,
  type LessonItem,
  type TodayLesson,
} from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"

const emptyCourseForm = {
  title: "",
  titleAr: "",
  description: "",
  classRoomId: "none",
  subjectId: "",
  published: false,
}

const emptyLessonForm = {
  title: "",
  titleAr: "",
  content: "",
  videoUrl: "",
  materialUrl: "",
  orderIndex: "",
}

/**
 * Lesson workspace: today's schedule summary + course manager with an
 * inline lessons editor (add / edit / delete lessons per course).
 */
export function TeacherLessons({ todayLessons }: { todayLessons: TodayLesson[] }) {
  const t = useT()
  const l = t.lms
  const tp = t.teacherPortal
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const courses = usePortalResource<CourseItem[] | { items: CourseItem[] }>(() => loadJson("/api/v1/courses"))
  const classDetails = usePortalResource<ClassDetail[]>(() => fetchClassDetails())
  const classList = listOf(classDetails.data)

  const [courseDialogOpen, setCourseDialogOpen] = useState(false)
  const [editingCourse, setEditingCourse] = useState<CourseItem | null>(null)
  const [courseForm, setCourseForm] = useState(emptyCourseForm)
  const [savingCourse, setSavingCourse] = useState(false)

  const [openCourse, setOpenCourse] = useState<CourseItem | null>(null)
  const [lessons, setLessons] = useState<LessonItem[]>([])
  const [lessonsLoading, setLessonsLoading] = useState(false)
  const [lessonsError, setLessonsError] = useState<string | null>(null)

  const [lessonDialogOpen, setLessonDialogOpen] = useState(false)
  const [editingLesson, setEditingLesson] = useState<LessonItem | null>(null)
  const [lessonForm, setLessonForm] = useState(emptyLessonForm)
  const [savingLesson, setSavingLesson] = useState(false)

  const courseRows = listOf(courses.data)

  // Subject options for the course dialog: the picked class's subjects, or the
  // union of every class's subjects when no class is selected. When editing a
  // course whose subject is not in the pool, keep it selectable.
  const subjectPool = (() => {
    let pool: { classSubjectId: string; subjectId: string; name: string; nameAr: string }[] = []
    if (courseForm.classRoomId && courseForm.classRoomId !== "none") {
      pool = classList.find((c) => c.id === courseForm.classRoomId)?.subjects ?? []
    } else {
      const seen = new Set<string>()
      for (const c of classList) {
        for (const s of c.subjects) {
          if (seen.has(s.subjectId)) continue
          seen.add(s.subjectId)
          pool.push(s)
        }
      }
    }
    const current = editingCourse?.subject
    if (current?.id && !pool.some((s) => s.subjectId === current.id)) {
      pool = [
        { classSubjectId: current.id, subjectId: current.id, name: current.name ?? "", nameAr: current.nameAr ?? "" },
        ...pool,
      ]
    }
    return pool
  })()

  function openCourseDialog(course: CourseItem | null) {
    setEditingCourse(course)
    setCourseForm(
      course
        ? {
            title: course.title ?? "",
            titleAr: course.titleAr ?? "",
            description: course.description ?? "",
            classRoomId: course.classRoom?.id ?? "none",
            subjectId: course.subject?.id ?? "",
            published: course.status === "PUBLISHED",
          }
        : emptyCourseForm
    )
    setCourseDialogOpen(true)
  }

  async function saveCourse(e: React.FormEvent) {
    e.preventDefault()
    if (!courseForm.subjectId) return
    setSavingCourse(true)
    try {
      const payload: Record<string, unknown> = {
        subjectId: courseForm.subjectId,
        title: courseForm.title,
        status: courseForm.published ? "PUBLISHED" : "DRAFT",
      }
      if (courseForm.titleAr) payload.titleAr = courseForm.titleAr
      if (courseForm.description) payload.description = courseForm.description
      if (courseForm.classRoomId && courseForm.classRoomId !== "none") payload.classRoomId = courseForm.classRoomId
      if (editingCourse) {
        await apiRequest(`/api/v1/courses/${editingCourse.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      } else {
        await apiRequest("/api/v1/courses", { method: "POST", body: JSON.stringify(payload) })
      }
      toast.success(l.saved)
      setCourseDialogOpen(false)
      courses.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSavingCourse(false)
    }
  }

  async function togglePublish(course: CourseItem) {
    try {
      await apiRequest(`/api/v1/courses/${course.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: course.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED" }),
      })
      toast.success(l.saved)
      courses.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  function removeCourse(course: CourseItem) {
    confirm({
      description: l.confirmDelete,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/courses/${course.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          if (openCourse?.id === course.id) setOpenCourse(null)
          courses.refetch()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  async function loadLessons(course: CourseItem) {
    setOpenCourse(course)
    setLessonsLoading(true)
    setLessonsError(null)
    try {
      const payload = await loadJson<unknown>(`/api/v1/courses/${course.id}`)
      const extracted = Array.isArray(payload)
        ? []
        : ((payload as { lessons?: LessonItem[] })?.lessons ??
          (payload as { course?: { lessons?: LessonItem[] } })?.course?.lessons ??
          [])
      setLessons(extracted)
    } catch (err) {
      setLessonsError(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLessonsLoading(false)
    }
  }

  function openLessonDialog(lesson: LessonItem | null) {
    setEditingLesson(lesson)
    setLessonForm(
      lesson
        ? {
            title: lesson.title ?? "",
            titleAr: lesson.titleAr ?? "",
            content: lesson.content ?? "",
            videoUrl: lesson.videoUrl ?? "",
            materialUrl: lesson.materialUrl ?? "",
            orderIndex: lesson.orderIndex != null ? String(lesson.orderIndex) : "",
          }
        : emptyLessonForm
    )
    setLessonDialogOpen(true)
  }

  async function saveLesson(e: React.FormEvent) {
    e.preventDefault()
    if (!openCourse) return
    setSavingLesson(true)
    try {
      const payload: Record<string, unknown> = { title: lessonForm.title }
      if (lessonForm.titleAr) payload.titleAr = lessonForm.titleAr
      if (lessonForm.content) payload.content = lessonForm.content
      if (lessonForm.videoUrl) payload.videoUrl = lessonForm.videoUrl
      if (lessonForm.materialUrl) payload.materialUrl = lessonForm.materialUrl
      if (lessonForm.orderIndex !== "") payload.orderIndex = Number(lessonForm.orderIndex)
      if (editingLesson) {
        await apiRequest(`/api/v1/lessons/${editingLesson.id}`, { method: "PATCH", body: JSON.stringify(payload) })
      } else {
        await apiRequest(`/api/v1/courses/${openCourse.id}/lessons`, { method: "POST", body: JSON.stringify(payload) })
      }
      toast.success(l.saved)
      setLessonDialogOpen(false)
      loadLessons(openCourse)
      courses.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSavingLesson(false)
    }
  }

  function removeLesson(lesson: LessonItem) {
    confirm({
      description: l.deleteLesson,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/lessons/${lesson.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          if (openCourse) loadLessons(openCourse)
          courses.refetch()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  return (
    <div className="space-y-6">
      {/* Today's timetable summary */}
      <PortalSection title={tp.todaySchedule}>
        {todayLessons.length === 0 ? (
          <PortalEmpty title={tp.noSlotsToday} />
        ) : (
          <div className="flex flex-wrap gap-2">
            {todayLessons.map((lesson, i) => (
              <div key={`${lesson.startTime}-${i}`} className="flex items-center gap-2 rounded-lg border px-3 py-2">
                <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold" dir="ltr">
                  {timeLabel(lesson.startTime)}–{timeLabel(lesson.endTime)}
                </span>
                <span className="text-sm font-medium">{bi(lesson.subject?.name, lesson.subject?.nameAr, locale)}</span>
                <span className="text-muted-foreground text-xs">
                  {bi(lesson.classRoom?.name, lesson.classRoom?.nameAr, locale)}
                </span>
              </div>
            ))}
          </div>
        )}
      </PortalSection>

      {/* Courses manager */}
      <PortalSection
        title={l.title}
        action={
          <Button size="sm" onClick={() => openCourseDialog(null)}>
            <Plus className="size-4" /> {l.newCourse}
          </Button>
        }
      >
        {courses.loading ? (
          <PortalLoading />
        ) : courses.error ? (
          <PortalError message={courses.error} onRetry={courses.refetch} />
        ) : courseRows.length === 0 ? (
          <PortalEmpty title={l.noCourses} />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {courseRows.map((course) => {
              const published = course.status === "PUBLISHED"
              return (
                <div key={course.id} className="flex flex-col gap-2.5 rounded-lg border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-semibold">
                        {bi(course.title, course.titleAr, locale)}
                      </h4>
                      <p className="text-muted-foreground mt-1 truncate text-xs">
                        {course.classRoom ? bi(course.classRoom.name, course.classRoom.nameAr, locale) : "—"}
                        {course.subject ? ` · ${bi(course.subject.name, course.subject.nameAr, locale)}` : ""}
                      </p>
                    </div>
                    <Badge variant={published ? "success" : "secondary"}>
                      {published ? l.statusPublished : l.statusDraft}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    <Layers className="size-3.5" />
                    <span dir="ltr">{course.lessonCount ?? 0}</span> {l.lessons}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => loadLessons(course)}>
                      {l.openLesson}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openCourseDialog(course)} aria-label={l.editCourse}>
                      <Pencil className="size-3.5" /> {t.common.edit}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => togglePublish(course)}>
                      {published ? l.unpublish : l.publish}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => removeCourse(course)}
                      aria-label={l.deleteCourse}
                    >
                      <Trash2 className="size-3.5" /> {t.common.delete}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>

      {/* Lessons editor for the opened course */}
      {openCourse && (
        <PortalSection
          title={`${bi(openCourse.title, openCourse.titleAr, locale)} · ${l.lessons}`}
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => loadLessons(openCourse)}>
                {t.common.view}
              </Button>
              <Button size="sm" onClick={() => openLessonDialog(null)}>
                <Plus className="size-4" /> {l.addLesson}
              </Button>
            </div>
          }
        >
          {lessonsLoading ? (
            <PortalLoading />
          ) : lessonsError ? (
            <PortalError message={lessonsError} onRetry={() => loadLessons(openCourse)} />
          ) : lessons.length === 0 ? (
            <PortalEmpty title={l.noLessons} />
          ) : (
            <div className="space-y-2">
              {lessons.map((lesson) => (
                <div
                  key={lesson.id}
                  className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {lesson.orderIndex != null && (
                      <span className="bg-muted w-7 shrink-0 rounded-md py-0.5 text-center font-mono text-xs" dir="ltr">
                        {lesson.orderIndex}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{bi(lesson.title, lesson.titleAr, locale)}</div>
                      <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px]">
                        {lesson.videoUrl ? (
                          <a
                            href={lesson.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary inline-flex items-center gap-1 hover:underline"
                            dir="ltr"
                          >
                            <ExternalLink className="size-3" /> {l.videoUrl}
                          </a>
                        ) : null}
                        {lesson.materialUrl ? (
                          <a
                            href={lesson.materialUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary inline-flex items-center gap-1 hover:underline"
                          >
                            <FileText className="size-3" /> {l.materialUrl}
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openLessonDialog(lesson)} aria-label={l.editLesson}>
                      <Pencil className="size-3.5" /> {t.common.edit}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => removeLesson(lesson)}
                      aria-label={l.deleteLesson}
                    >
                      <Trash2 className="size-3.5" /> {t.common.delete}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PortalSection>
      )}

      {/* Course create / edit dialog */}
      <Dialog open={courseDialogOpen} onOpenChange={setCourseDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingCourse ? l.editCourse : l.newCourse}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveCourse} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="course-title">{l.courseTitle}</Label>
              <Input
                id="course-title"
                required
                dir="ltr"
                value={courseForm.title}
                onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="course-title-ar">{l.courseTitleAr}</Label>
              <Input
                id="course-title-ar"
                dir="rtl"
                value={courseForm.titleAr}
                onChange={(e) => setCourseForm({ ...courseForm, titleAr: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="course-class">{l.classOptional}</Label>
              <Select
                value={courseForm.classRoomId}
                onValueChange={(v) => setCourseForm({ ...courseForm, classRoomId: v, subjectId: "" })}
              >
                <SelectTrigger id="course-class" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t.common.none}</SelectItem>
                  {classList.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {bi(c.name, c.nameAr, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="course-subject">{t.portal.subject}</Label>
              <Select value={courseForm.subjectId || "none"} onValueChange={(v) => setCourseForm({ ...courseForm, subjectId: v === "none" ? "" : v })}>
                <SelectTrigger id="course-subject" className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" disabled>
                    {t.common.select}
                  </SelectItem>
                  {subjectPool.map((s) => (
                    <SelectItem key={s.subjectId} value={s.subjectId}>
                      {bi(s.name, s.nameAr, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="course-description">{l.description}</Label>
              <Textarea
                id="course-description"
                rows={3}
                value={courseForm.description}
                onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch
                id="course-published"
                checked={courseForm.published}
                onCheckedChange={(v) => setCourseForm({ ...courseForm, published: v })}
                aria-label={courseForm.published ? l.statusPublished : l.statusDraft}
              />
              <Label htmlFor="course-published" className="text-sm font-normal">
                {courseForm.published ? l.statusPublished : l.statusDraft}
              </Label>
            </div>
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setCourseDialogOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={savingCourse || !courseForm.subjectId}>
                {savingCourse ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Lesson create / edit dialog */}
      <Dialog open={lessonDialogOpen} onOpenChange={setLessonDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingLesson ? l.editLesson : l.addLesson}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveLesson} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lesson-title">{l.lessonTitle}</Label>
              <Input
                id="lesson-title"
                required
                dir="ltr"
                value={lessonForm.title}
                onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lesson-title-ar">{l.lessonTitleAr}</Label>
              <Input
                id="lesson-title-ar"
                dir="rtl"
                value={lessonForm.titleAr}
                onChange={(e) => setLessonForm({ ...lessonForm, titleAr: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="lesson-content">{l.lessonContent}</Label>
              <Textarea
                id="lesson-content"
                rows={4}
                value={lessonForm.content}
                onChange={(e) => setLessonForm({ ...lessonForm, content: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lesson-video">{l.videoUrl}</Label>
              <Input
                id="lesson-video"
                dir="ltr"
                value={lessonForm.videoUrl}
                onChange={(e) => setLessonForm({ ...lessonForm, videoUrl: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lesson-material">{l.materialUrl}</Label>
              <Input
                id="lesson-material"
                dir="ltr"
                value={lessonForm.materialUrl}
                onChange={(e) => setLessonForm({ ...lessonForm, materialUrl: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lesson-order">{l.order}</Label>
              <Input
                id="lesson-order"
                type="number"
                min={0}
                dir="ltr"
                value={lessonForm.orderIndex}
                onChange={(e) => setLessonForm({ ...lessonForm, orderIndex: e.target.value })}
              />
            </div>
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setLessonDialogOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={savingLesson}>
                {savingLesson ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {confirmDialog}
    </div>
  )
}
