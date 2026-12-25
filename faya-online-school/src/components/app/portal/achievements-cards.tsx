"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useT, useLocale } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { postForm } from "@/components/app/portal/student-shared"
import { Badge } from "@/components/ui/badge"

interface AchievementBadge {
  id: string
  awardedAt: string
  note: string | null
  auto: boolean
  code: string
  name: string
  nameAr: string
  description: string | null
  descriptionAr: string | null
  icon: string
  color: string
}

interface AchievementPortfolioItem {
  id: string
  kind: string
  title: string
  titleAr: string | null
  description: string | null
  descriptionAr: string | null
  fileName: string | null
  hasFile: boolean
  date: string
}

interface AchievementsPayload {
  role: string
  students: {
    studentId: string
    fullName: string
    fullNameAr: string | null
    studentNo: string
    badges: AchievementBadge[]
    portfolio: AchievementPortfolioItem[]
  }[]
}

function pick(locale: string, en: string, ar: string | null | undefined): string {
  return locale === "ar" && ar ? ar : en
}

function formatDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale === "ar" ? "ar" : "en-GB", { day: "numeric", month: "short", year: "numeric" })
}

/**
 * FUT-09: the badge shelf and the digital portfolio for the student and
 * parent portals. One fetch of the role-scoped /api/v1/assistant/achievements
 * feeds both sections; for a parent the two cards repeat per child, exactly
 * like the study coach card does.
 */
export function AchievementsCards() {
  const resource = usePortalResource<AchievementsPayload>(() => loadJson<AchievementsPayload>("/api/v1/assistant/achievements"))

  if (resource.loading) return null
  if (resource.error || !resource.data) return null

  const students = resource.data.students
  const isStudent = resource.data.role === "STUDENT"

  return (
    <>
      {students.map((student) => (
        <StudentAchievements key={student.studentId} student={student} multiple={students.length > 1} isStudent={isStudent} refetch={resource.refetch} />
      ))}
    </>
  )
}

/** One student's shelf + portfolio; the student can add their own work with a
 * title and a note (and an optional file, same rules as homework). */
function StudentAchievements({
  student,
  multiple,
  isStudent,
  refetch,
}: {
  student: AchievementsPayload["students"][number]
  multiple: boolean
  isStudent: boolean
  refetch: () => void
}) {
  const t = useT()
  const { locale } = useLocale()
  const a = t.achievements
  const [title, setTitle] = useState("")
  const [note, setNote] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLDivElement>(null)

  const label = pick(locale, student.fullName, student.fullNameAr)

  async function addWork() {
    if (!title.trim()) return
    setBusy(true)
    try {
      const form = new FormData()
      form.set("kind", "OTHER")
      form.set("title", title.trim())
      if (note.trim()) form.set("description", note.trim())
      form.set("date", new Date().toISOString().slice(0, 10))
      if (file && file.size > 0) form.set("file", file)
      // apiRequest forces a JSON content-type — multipart goes through postForm.
      await postForm(`/api/v1/students/${student.studentId}/portfolio`, form)
      toast.success(t.common.saved)
      setTitle("")
      setNote("")
      setFile(null)
      refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }


  return (
    <div className="space-y-3" data-testid={`achievements-${student.studentId}`}>
      {/* --- badge shelf --- */}
            <PortalSection title={multiple ? `${a.badgesTitle} · ${label}` : a.badgesTitle}>
              {student.badges.length === 0 ? (
                <PortalEmpty title={a.badgesEmpty} hint={a.badgesEmptyHint} />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2" data-testid="badge-shelf">
                  {student.badges.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-start gap-3 rounded-lg border p-3"
                      style={{ borderColor: `${b.color}55` }}
                      title={pick(locale, b.description ?? "", b.descriptionAr)}
                    >
                      <span className="text-2xl leading-none" aria-hidden>
                        {b.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{pick(locale, b.name, b.nameAr)}</p>
                        <p className="text-muted-foreground text-xs">
                          {formatDate(b.awardedAt, locale)} · {b.auto ? a.autoAward : a.manualAward}
                        </p>
                        {b.note && <p className="text-muted-foreground mt-1 text-xs">{b.note}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </PortalSection>

      {/* --- digital portfolio --- */}
            <PortalSection title={multiple ? `${a.portfolioTitle} · ${label}` : a.portfolioTitle}>
              {student.portfolio.length === 0 ? (
                <PortalEmpty title={a.portfolioEmpty} hint={a.portfolioEmptyHint} />
              ) : (
                <div className="space-y-3" data-testid="portfolio-list">
                  {student.portfolio.map((item) => (
                    <div key={item.id} className="border-b pb-3 last:border-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-xs font-normal">{(a.kindLabels as Record<string, string>)[item.kind] ?? item.kind}</Badge>
                        <span className="text-sm font-medium">{pick(locale, item.title, item.titleAr)}</span>
                        <span className="text-muted-foreground text-xs" dir="ltr">{formatDate(item.date, locale)}</span>
                      </div>
                      {pick(locale, item.description ?? "", item.descriptionAr) && (
                        <p className="text-muted-foreground mt-1 text-sm">{pick(locale, item.description ?? "", item.descriptionAr)}</p>
                      )}
                      {item.hasFile && (
                        <a
                          className="text-primary mt-1 inline-block text-xs underline underline-offset-2"
                          href={`/api/v1/students/${student.studentId}/portfolio/${item.id}/file`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {item.fileName ?? a.openLink}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </PortalSection>
      {/* --- add work (students only) --- */}
      {isStudent && (
        <PortalSection title={a.addWork}>
          <div ref={formRef} className="space-y-2" data-testid="student-add-work">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="pf-work-title">{a.workTitle}</Label>
                <Input id="pf-work-title" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="student-work-title" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pf-work-file">{a.fileOptional}</Label>
                <Input id="pf-work-file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pf-work-note">{a.workNote}</Label>
              <Textarea rows={2} id="pf-work-note" value={note} onChange={(e) => setNote(e.target.value)} data-testid="student-work-note" />
            </div>
            <Button onClick={addWork} disabled={busy || !title.trim()} data-testid="student-work-add">
              {a.addWork}
            </Button>
          </div>
        </PortalSection>
      )}
    </div>
  )
}
