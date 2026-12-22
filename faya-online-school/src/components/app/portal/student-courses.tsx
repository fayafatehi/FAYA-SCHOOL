"use client"

import { useState } from "react"
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Circle, ExternalLink, FileText, Layers, MessagesSquare, PlayCircle } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "sonner"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { pick, refName, asItems, type CourseDetail, type CourseListItem, type LessonItem } from "@/components/app/portal/student-shared"

function lessonCountOf(c: CourseListItem): number {
  return c.lessonCount ?? c._count?.lessons ?? 0
}

/** My courses: grid of published course cards → inline detail with lesson viewer. */
export function StudentCourses() {
  const t = useT()
  const lms = t.lms
  const { locale } = useLocale()

  const courses = usePortalResource(async () => asItems<CourseListItem>(await loadJson("/api/v1/courses")))
  const [courseId, setCourseId] = useState<string | null>(null)
  const items = courses.data ?? []

  if (courseId) {
    return <CourseDetail courseId={courseId} onBack={() => setCourseId(null)} />
  }

  if (courses.loading) return <PortalLoading rows={4} />
  if (courses.error) return <PortalError message={courses.error} onRetry={courses.refetch} />
  if (items.length === 0) return <PortalEmpty title={lms.noCourses} hint={t.portal.notEnrolled} />

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="student-courses">
      {items.map((c) => (
        <Card key={c.id} className="flex h-full flex-col py-4 transition-shadow hover:shadow-md">
          <CardContent className="flex flex-1 flex-col gap-2 px-4">
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-sm font-semibold">{pick(locale, c.title, c.titleAr)}</h4>
              <Badge variant="info" className="shrink-0">
                <Layers className="size-3" /> <span dir="ltr">{lessonCountOf(c)}</span>
              </Badge>
            </div>
            <div className="text-muted-foreground text-xs">{refName(locale, c.subject)}</div>
            {c.description ? <p className="text-muted-foreground line-clamp-2 text-xs">{c.description}</p> : null}
            <div className="mt-auto pt-2">
              <Button size="sm" variant="outline" className="w-full" onClick={() => setCourseId(c.id)}>
                <BookOpen className="size-3.5" /> {lms.viewCourse}
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function CourseDetail({ courseId, onBack }: { courseId: string; onBack: () => void }) {
  const t = useT()
  const lms = t.lms
  const { locale } = useLocale()

  const detail = usePortalResource(async () => loadJson<CourseDetail>(`/api/v1/courses/${courseId}`))
  const [lessonId, setLessonId] = useState<string | null>(null)
  const [showForum, setShowForum] = useState(false)

  if (detail.loading) return <PortalLoading rows={4} />
  if (detail.error) return <PortalError message={detail.error} onRetry={detail.refetch} />

  const course = detail.data
  const lessons = [...(course?.lessons ?? [])].sort((a, b) => a.orderIndex - b.orderIndex)
  const current = lessons.findIndex((l) => l.id === lessonId)
  const lesson = current >= 0 ? lessons[current] : null
  const doneCount = lessons.filter((l) => (l as LessonItem & { completed?: boolean | null }).completed).length
  const progressPct = lessons.length > 0 ? Math.round((doneCount / lessons.length) * 100) : 0

  return (
    <div className="space-y-4" data-testid="student-course-detail">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={onBack}>
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.back}
        </Button>
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">{course ? pick(locale, course.title, course.titleAr) : ""}</h3>
          <p className="text-muted-foreground text-xs">{course ? refName(locale, course.subject) : ""}</p>
        </div>
      </div>

      {lessons.length > 0 && (
        <div className="rounded-lg border px-3 py-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">{lms.progress}</span>
            <span dir="ltr">{doneCount}/{lessons.length} · {progressPct}%</span>
          </div>
          <div className="bg-muted mt-1.5 h-2 w-full overflow-hidden rounded-full">
            <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      <div>
        <Button size="sm" variant={showForum ? "default" : "outline"} onClick={() => setShowForum(!showForum)}>
          <MessagesSquare className="size-3.5" /> {lms.forum}
        </Button>
        {showForum && <CourseForum courseId={courseId} />}
      </div>

      {lesson ? (
        <LessonViewer
          lesson={lesson}
          position={current + 1}
          total={lessons.length}
          hasPrev={current > 0}
          hasNext={current < lessons.length - 1}
          onPrev={() => setLessonId(lessons[current - 1]?.id ?? null)}
          onNext={() => setLessonId(lessons[current + 1]?.id ?? null)}
          onClose={() => setLessonId(null)}
          onToggleComplete={async () => {
            const done = !(lesson as LessonItem & { completed?: boolean | null }).completed
            try {
              await loadJson(`/api/v1/lessons/${lesson.id}/progress`, {
                method: "POST",
                body: JSON.stringify({ completed: done }),
              })
              await detail.refetch()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        />
      ) : lessons.length === 0 ? (
        <PortalEmpty title={lms.noLessons} />
      ) : (
        <ol className="space-y-2">
          {lessons.map((l, i) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => setLessonId(l.id)}
                className="hover:bg-accent flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors"
              >
                <span className="text-muted-foreground w-6 text-xs" dir="ltr">
                  {i + 1}.
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {(l as LessonItem & { completed?: boolean | null }).completed ? (
                      <CheckCircle2 className="mr-1 inline size-3.5 text-emerald-600" />
                    ) : null}
                    {pick(locale, l.title, l.titleAr)}
                  </span>
                  {(l.videoUrl || l.materialUrl) && (
                    <span className="text-muted-foreground mt-0.5 flex gap-2 text-[11px]">
                      {l.videoUrl && (
                        <span className="inline-flex items-center gap-1">
                          <PlayCircle className="size-3" /> {lms.videoUrl}
                        </span>
                      )}
                      {l.materialUrl && (
                        <span className="inline-flex items-center gap-1">
                          <FileText className="size-3" /> {lms.materialUrl}
                        </span>
                      )}
                    </span>
                  )}
                </span>
                <PlayCircle className="text-muted-foreground size-4 shrink-0" />
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function LessonViewer({
  lesson,
  position,
  total,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onToggleComplete,
}: {
  lesson: LessonItem & { completed?: boolean | null }
  position: number
  total: number
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onToggleComplete: () => Promise<void>
}) {
  const t = useT()
  const lms = t.lms
  const { locale } = useLocale()
  const completed = !!lesson.completed

  const paragraphs = (lesson.content ?? "")
    .split(/\n{2,}|\r\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold">{pick(locale, lesson.title, lesson.titleAr)}</h4>
          <p className="text-muted-foreground text-xs" dir="ltr">
            {position}/{total}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={!hasPrev} onClick={onPrev}>
            <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.previous}
          </Button>
          <Button size="sm" variant="outline" disabled={!hasNext} onClick={onNext}>
            {t.common.next} <ArrowRight className="size-4 rtl:rotate-180" />
          </Button>
          <Button size="sm" variant={completed ? "default" : "outline"} onClick={() => void onToggleComplete()}>
            <CheckCircle2 className="size-4" /> {completed ? lms.completed : lms.markComplete}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t.common.back}
          </Button>
        </div>
      </div>

      {paragraphs.length === 0 ? (
        <PortalEmpty title={lms.lessonContent} hint={t.common.none} />
      ) : (
        <div className="space-y-3">
          {paragraphs.map((p, i) => (
            <p key={i} className="text-sm leading-relaxed whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
      )}

      {(lesson.videoUrl || lesson.materialUrl) && (
        <div className="flex flex-wrap gap-2">
          {lesson.videoUrl && (
            <Button asChild size="sm">
              <a href={lesson.videoUrl} target="_blank" rel="noreferrer" dir="ltr">
                <PlayCircle className="size-4" /> {lms.videoUrl} <ExternalLink className="size-3" />
              </a>
            </Button>
          )}
          {lesson.materialUrl && (
            <Button asChild size="sm" variant="outline">
              <a href={lesson.materialUrl} target="_blank" rel="noreferrer" dir="ltr">
                <FileText className="size-4" /> {lms.materialUrl} <ExternalLink className="size-3" />
              </a>
            </Button>
          )}
        </div>
      )}
    </div>
  )
}


interface ThreadItem {
  id: string
  title: string
  body: string
  resolved: boolean
  createdAt: string
  author: { id: string; name: string; nameAr: string | null; role: string }
  replyCount: number
  hasAnswer: boolean
}

interface ThreadDetail {
  thread: ThreadItem
  posts: { id: string; body: string; isAnswer: boolean; createdAt: string; author: { id: string; name: string; nameAr: string | null; role: string } }[]
}

/** Course discussion forum (Phase 6): ask questions, read answers, reply. */
export function CourseForum({ courseId }: { courseId: string }) {
  const t = useT()
  const lms = t.lms
  const { locale } = useLocale()

  const threadsRes = usePortalResource(async () => {
    const d = await loadJson<{ items: ThreadItem[] }>(`/api/v1/discussions?courseId=${courseId}`)
    return d.items
  })
  const [openThreadId, setOpenThreadId] = useState<string | null>(null)
  const [thread, setThread] = useState<ThreadDetail | null>(null)
  const [newTitle, setNewTitle] = useState("")
  const [newBody, setNewBody] = useState("")
  const [replyBody, setReplyBody] = useState("")
  const [busy, setBusy] = useState(false)

  const openThread = async (id: string) => {
    setOpenThreadId(id)
    setThread(null)
    try {
      setThread(await loadJson<ThreadDetail>(`/api/v1/discussions/${id}`))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const createThread = async () => {
    setBusy(true)
    try {
      await loadJson("/api/v1/discussions", {
        method: "POST",
        body: JSON.stringify({ courseId, title: newTitle, body: newBody }),
      })
      toast.success(lms.saved)
      setNewTitle("")
      setNewBody("")
      await threadsRes.refetch()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const sendReply = async (isAnswer = false) => {
    if (!openThreadId || !replyBody.trim()) return
    setBusy(true)
    try {
      await loadJson(`/api/v1/discussions/${openThreadId}`, {
        method: "POST",
        body: JSON.stringify({ body: replyBody, isAnswer }),
      })
      setReplyBody("")
      await openThread(openThreadId)
      await threadsRes.refetch()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (openThreadId) {
    return (
      <div className="mt-3 space-y-3">
        <Button size="sm" variant="outline" onClick={() => setOpenThreadId(null)}>
          <ArrowLeft className="size-4 rtl:rotate-180" /> {t.common.back}
        </Button>
        {!thread ? (
          <PortalLoading rows={2} />
        ) : (
          <div className="space-y-3">
            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">{thread.thread.title}</h4>
                {thread.thread.resolved && <Badge variant="success">{lms.resolved}</Badge>}
              </div>
              <p className="text-muted-foreground mt-1 text-xs">{thread.thread.author.name}</p>
              <p className="mt-2 whitespace-pre-line text-sm">{thread.thread.body}</p>
            </div>
            {thread.posts.map((p) => (
              <div key={p.id} className={`rounded-lg border p-3 ${p.isAnswer ? "border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/20" : ""}`}>
                <p className="text-muted-foreground text-xs">
                  {p.author.name} · {p.author.role} {p.isAnswer ? `· ✓ ${lms.teacherAnswer}` : ""}
                </p>
                <p className="mt-1.5 whitespace-pre-line text-sm">{p.body}</p>
              </div>
            ))}
            <div className="grid gap-2">
              <Textarea rows={2} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder={lms.writeReply} />
              <Button size="sm" disabled={busy || !replyBody.trim()} onClick={() => sendReply()}>{lms.reply}</Button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="mt-3 space-y-3" data-testid="course-forum">
      {threadsRes.loading ? (
        <PortalLoading rows={2} />
      ) : threadsRes.error ? (
        <PortalError message={threadsRes.error} onRetry={threadsRes.refetch} />
      ) : (threadsRes.data ?? []).length === 0 ? (
        <PortalEmpty title={lms.noThreads} hint={lms.askQuestion} />
      ) : (
        <ul className="space-y-2">
          {(threadsRes.data ?? []).map((th) => (
            <li key={th.id}>
              <button type="button" onClick={() => openThread(th.id)} className="hover:bg-accent flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{th.title}</span>
                  <span className="text-muted-foreground text-xs">{th.author.name} · <span dir="ltr">{th.replyCount}</span> {lms.replies}</span>
                </span>
                {th.resolved && <Badge variant="success">{lms.resolved}</Badge>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-2 rounded-lg border p-3">
        <p className="text-xs font-semibold">{lms.askQuestion}</p>
        <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder={lms.threadTitle} />
        <Textarea rows={3} value={newBody} onChange={(e) => setNewBody(e.target.value)} placeholder={lms.writeReply} />
        <Button size="sm" disabled={busy || !newTitle.trim() || !newBody.trim()} onClick={() => void createThread()}>
          <MessagesSquare className="size-3.5" /> {t.common.add}
        </Button>
      </div>
    </div>
  )
}
