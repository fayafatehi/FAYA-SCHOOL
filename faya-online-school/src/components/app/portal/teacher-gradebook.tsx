"use client"

import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import {
  bi,
  fetchClassDetails,
  fetchTermsWithFallback,
  gradeTypeKey,
  GRADE_TYPES,
  listOf,
  studentAverage,
  type ClassDetail,
  type GradeStudent,
  type GradeType,
  type TeacherClass,
  type TermItem,
} from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"

interface GradesPayload {
  classSubject: {
    classRoom: { name: string; nameAr: string }
    subject: { name: string; nameAr: string }
  }
  students: GradeStudent[]
}

interface DraftEntry {
  score: string
  outOf: string
  note: string
}

const emptyDraft: DraftEntry = { score: "", outOf: "", note: "" }

/**
 * Gradebook: term + class + class-subject pickers and a score entry grid.
 * classSubjectId is resolved from GET /api/v1/classes (classSubjects include).
 */
export function TeacherGradebook({
  classes,
  preselectedClassId,
  teacherId,
}: {
  classes: TeacherClass[]
  preselectedClassId: string | null
  /** Employee id of the signed-in teacher (from the portal summary). */
  teacherId?: string | null
}) {
  const t = useT()
  const g = t.grades
  const { locale } = useLocale()

  const terms = usePortalResource<TermItem[]>(() => fetchTermsWithFallback())
  const classDetails = usePortalResource<ClassDetail[]>(() => fetchClassDetails())

  const [termId, setTermId] = useState("")
  const [classId, setClassId] = useState(preselectedClassId ?? "")
  const [classSubjectId, setClassSubjectId] = useState("")
  const [type, setType] = useState<GradeType>("QUIZ")
  const [drafts, setDrafts] = useState<Record<string, DraftEntry>>({})
  const [saving, setSaving] = useState(false)

  const termRows = useMemo(() => listOf(terms.data), [terms.data])

  // Default the term to the active one once terms arrive.
  useEffect(() => {
    if (!termId && termRows.length > 0) {
      const active = termRows.find((x) => x.isActive) ?? termRows[0]
      setTermId(active.id)
    }
  }, [termId, termRows])

  // Jumping here from a class card preselects that class.
  useEffect(() => {
    if (preselectedClassId) {
      setClassId(preselectedClassId)
      setClassSubjectId("")
      setDrafts({})
    }
  }, [preselectedClassId])

  const classList = useMemo(() => listOf(classDetails.data), [classDetails.data])
  const visibleClasses = useMemo(() => {
    if (classes.length === 0) return classList
    const allowed = new Set(classes.map((c) => c.id))
    const filtered = classList.filter((c) => allowed.has(c.id))
    return filtered.length > 0 ? filtered : classList
  }, [classList, classes])

  const selectedClass = visibleClasses.find((c) => c.id === classId)
  // Only class-subjects assigned to the signed-in teacher — picking another
  // teacher's subject would be a guaranteed 403 on save.
  const subjectOptions = useMemo(() => {
    const all = selectedClass?.subjects ?? []
    if (!teacherId) return []
    return all.filter((s) => s.teacherId === teacherId)
  }, [selectedClass, teacherId])

  const grades = usePortalResource<GradesPayload | null>(() => {
    if (!termId || !classSubjectId) return Promise.resolve(null)
    return loadJson(`/api/v1/grades?termId=${termId}&classSubjectId=${classSubjectId}`)
  })

  const students = grades.data?.students ?? []
  const filled = Object.entries(drafts).filter(([, d]) => d.score !== "")

  function setDraft(studentId: string, patch: Partial<DraftEntry>) {
    setDrafts((prev) => ({ ...prev, [studentId]: { ...emptyDraft, ...prev[studentId], ...patch } }))
  }

  async function saveScores() {
    if (!termId || !classSubjectId) return
    const items: { studentId: string; score: number; maxScore?: number; note?: string }[] = []
    for (const [studentId, d] of filled) {
      const score = Number(d.score)
      const maxScore = d.outOf !== "" ? Number(d.outOf) : 100
      if (Number.isNaN(score) || Number.isNaN(maxScore) || score < 0 || score > maxScore || maxScore <= 0) {
        toast.error(g.invalidScore)
        return
      }
      const item: { studentId: string; score: number; maxScore?: number; note?: string } = { studentId, score }
      if (d.outOf !== "") item.maxScore = maxScore
      if (d.note) item.note = d.note
      items.push(item)
    }
    if (items.length === 0) return
    setSaving(true)
    try {
      await apiRequest("/api/v1/grades", {
        method: "POST",
        body: JSON.stringify({ termId, classSubjectId, type, items }),
      })
      toast.success(g.saved)
      setDrafts({})
      grades.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  const typeLabel = (v: string) => g[gradeTypeKey(v) as keyof typeof g] as string

  return (
    <div className="space-y-4">
      <PortalSection
        title={g.title}
        action={
          <Button size="sm" onClick={saveScores} disabled={saving || filled.length === 0}>
            {saving ? t.common.saving : g.saveScores}
          </Button>
        }
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="grade-term">{g.selectTerm}</Label>
            <Select
              value={termId || "none"}
              onValueChange={(v) => {
                setTermId(v === "none" ? "" : v)
                setDrafts({})
                grades.refetch()
              }}
            >
              <SelectTrigger id="grade-term" className="w-full">
                <SelectValue placeholder={t.common.select} />
              </SelectTrigger>
              <SelectContent>
                {termRows.map((term) => (
                  <SelectItem key={term.id} value={term.id}>
                    {bi(term.name, term.nameAr, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="grade-class">{g.selectClass}</Label>
            <Select
              value={classId || "none"}
              onValueChange={(v) => {
                setClassId(v === "none" ? "" : v)
                setClassSubjectId("")
                setDrafts({})
                grades.refetch()
              }}
            >
              <SelectTrigger id="grade-class" className="w-full">
                <SelectValue placeholder={t.common.select} />
              </SelectTrigger>
              <SelectContent>
                {visibleClasses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {bi(c.name, c.nameAr, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="grade-subject">{g.selectSubject}</Label>
            <Select
              value={classSubjectId || "none"}
              onValueChange={(v) => {
                setClassSubjectId(v === "none" ? "" : v)
                setDrafts({})
                grades.refetch()
              }}
            >
              <SelectTrigger id="grade-subject" className="w-full">
                <SelectValue placeholder={t.common.select} />
              </SelectTrigger>
              <SelectContent>
                {subjectOptions.map((s) => (
                  <SelectItem key={s.classSubjectId} value={s.classSubjectId}>
                    {bi(s.name, s.nameAr, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {terms.loading || classDetails.loading ? (
          <PortalLoading rows={3} />
        ) : terms.error ? (
          <PortalError message={terms.error} onRetry={terms.refetch} />
        ) : classDetails.error ? (
          <PortalError message={classDetails.error} onRetry={classDetails.refetch} />
        ) : !termId ? (
          <PortalEmpty title={g.selectTerm} hint={termRows.length === 0 ? t.common.noResults : undefined} />
        ) : !classId ? (
          <PortalEmpty title={g.selectClass} />
        ) : !classSubjectId ? (
          <PortalEmpty title={g.selectSubject} />
        ) : grades.loading ? (
          <PortalLoading rows={4} />
        ) : grades.error ? (
          <PortalError message={grades.error} onRetry={grades.refetch} />
        ) : students.length === 0 ? (
          <PortalEmpty title={g.noRecords} />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="grade-type">{g.pickType}</Label>
                <Select value={type} onValueChange={(v) => setType(v as GradeType)}>
                  <SelectTrigger id="grade-type" className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GRADE_TYPES.map((gt) => (
                      <SelectItem key={gt} value={gt}>
                        {typeLabel(gt)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-muted-foreground pb-2 text-xs">{g.addRecord}</p>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.common.name}</TableHead>
                  <TableHead className="text-center">{g.studentAverage}</TableHead>
                  <TableHead>{g.recordType}</TableHead>
                  <TableHead className="w-24 text-center">{g.score}</TableHead>
                  <TableHead className="w-24 text-center">{g.outOf}</TableHead>
                  <TableHead className="w-40">{g.note}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map((s) => {
                  const draft = drafts[s.studentId] ?? emptyDraft
                  const avg = studentAverage(s.records)
                  return (
                    <TableRow key={s.studentId}>
                      <TableCell>
                        <div className="font-medium">
                          {locale === "ar" && s.fullNameAr ? s.fullNameAr : s.fullName}
                        </div>
                        <div className="text-muted-foreground font-mono text-[10px]" dir="ltr">
                          {s.studentNo}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <span
                          className={`font-display text-sm font-semibold ${
                            avg != null && avg < 50 ? "text-destructive" : ""
                          }`}
                          dir="ltr"
                        >
                          {avg != null ? `${avg}%` : "—"}
                        </span>
                      </TableCell>
                      <TableCell>
                        {s.records.length === 0 ? (
                          <span className="text-muted-foreground text-xs">—</span>
                        ) : (
                          <div className="flex max-w-64 flex-wrap gap-1">
                            {s.records.map((r) => (
                              <Badge key={r.id} variant="outline" className="font-normal">
                                {typeLabel(r.type)} <span dir="ltr">{r.score}/{r.maxScore}</span>
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step="0.5"
                          dir="ltr"
                          aria-label={`${g.score} — ${s.fullName}`}
                          className="w-20"
                          value={draft.score}
                          onChange={(e) => setDraft(s.studentId, { score: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={1}
                          dir="ltr"
                          placeholder="100"
                          aria-label={`${g.outOf} — ${s.fullName}`}
                          className="w-20"
                          value={draft.outOf}
                          onChange={(e) => setDraft(s.studentId, { outOf: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          aria-label={`${g.note} — ${s.fullName}`}
                          className="w-full min-w-28"
                          value={draft.note}
                          onChange={(e) => setDraft(s.studentId, { note: e.target.value })}
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </>
        )}
      </PortalSection>
    </div>
  )
}
