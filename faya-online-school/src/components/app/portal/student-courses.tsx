"use client"

import { useState } from "react"
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, FileText, Layers, PlayCircle } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { PortalEmpty, PortalError, PortalLoading, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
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

  if (detail.loading) return <PortalLoading rows={4} />
  if (detail.error) return <PortalError message={detail.error} onRetry={detail.refetch} />

  const course = detail.data
  const lessons = [...(course?.lessons ?? [])].sort((a, b) => a.orderIndex - b.orderIndex)
  const current = lessons.findIndex((l) => l.id === lessonId)
  const lesson = current >= 0 ? lessons[current] : null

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
                  <span className="block truncate text-sm font-medium">{pick(locale, l.title, l.titleAr)}</span>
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
}: {
  lesson: LessonItem
  position: number
  total: number
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
}) {
  const t = useT()
  const lms = t.lms
  const { locale } = useLocale()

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
