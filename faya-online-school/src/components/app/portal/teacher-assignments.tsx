"use client"

import { useState } from "react"
import { ClipboardList, Plus, FileText } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import {
  bi,
  fetchClassDetails,
  listOf,
  toIsoLocal,
  type AssignmentItem,
  type ClassDetail,
  type SubmissionItem,
} from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDate, formatDateTime } from "@/lib/utils"

const emptyForm = {
  title: "",
  titleAr: "",
  description: "",
  classRoomId: "",
  subjectId: "",
  dueDate: "",
  maxScore: "",
}

interface RowDraft {
  score: string
  feedback: string
}

const emptyRowDraft: RowDraft = { score: "", feedback: "" }

/**
 * Assignments tab: teacher-scoped assignment list with create dialog and a
 * per-assignment submissions grading dialog.
 */
export function TeacherAssignments({ onChanged }: { onChanged?: () => void }) {
  const t = useT()
  const hw = t.homework
  const g = t.grades
  const tp = t.teacherPortal
  const { locale } = useLocale()

  const res = usePortalResource<AssignmentItem[] | { items: AssignmentItem[] }>(() => loadJson("/api/v1/assignments"))
  const classDetails = usePortalResource<ClassDetail[]>(() => fetchClassDetails())
  const classList = listOf(classDetails.data)
  const items = listOf(res.data)

  // create dialog
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [creating, setCreating] = useState(false)

  // grading dialog
  const [grading, setGrading] = useState<AssignmentItem | null>(null)
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([])
  const [subsLoading, setSubsLoading] = useState(false)
  const [subsError, setSubsError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({})
  const [rowSaving, setRowSaving] = useState<Record<string, boolean>>({})

  const subjectPool = form.classRoomId
    ? (classList.find((c) => c.id === form.classRoomId)?.subjects ?? [])
    : []

  function openCreate() {
    setForm(emptyForm)
    setCreateOpen(true)
  }

  async function saveAssignment(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    try {
      const payload: Record<string, unknown> = {
        classRoomId: form.classRoomId,
        subjectId: form.subjectId,
        title: form.title,
      }
      if (form.titleAr) payload.titleAr = form.titleAr
      if (form.description) payload.description = form.description
      const iso = toIsoLocal(form.dueDate)
      if (iso) payload.dueDate = iso
      if (form.maxScore !== "") payload.maxScore = Number(form.maxScore)
      await apiRequest("/api/v1/assignments", { method: "POST", body: JSON.stringify(payload) })
      toast.success(hw.created)
      setCreateOpen(false)
      res.refetch()
      onChanged?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setCreating(false)
    }
  }

  async function openGrading(assignment: AssignmentItem) {
    setGrading(assignment)
    setSubmissions([])
    setDrafts({})
    setSubsError(null)
    setSubsLoading(true)
    try {
      const data = await loadJson<{ items?: SubmissionItem[] } | SubmissionItem[]>(
        `/api/v1/assignments/${assignment.id}/submissions`
      )
      const rows = Array.isArray(data) ? data : (data.items ?? [])
      setSubmissions(rows)
      const d: Record<string, RowDraft> = {}
      for (const s of rows) {
        d[s.studentId] = { score: s.score != null ? String(s.score) : "", feedback: s.feedback ?? "" }
      }
      setDrafts(d)
    } catch (err) {
      setSubsError(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSubsLoading(false)
    }
  }

  function setDraft(studentId: string, patch: Partial<RowDraft>) {
    setDrafts((prev) => ({ ...prev, [studentId]: { ...emptyRowDraft, ...prev[studentId], ...patch } }))
  }

  async function saveRow(sub: SubmissionItem) {
    if (!grading) return
    const draft = drafts[sub.studentId]
    if (!draft) return
    const score = draft.score === "" ? null : Number(draft.score)
    if (score != null && (Number.isNaN(score) || score < 0 || (grading.maxScore != null && score > grading.maxScore))) {
      toast.error(g.invalidScore)
      return
    }
    setRowSaving((prev) => ({ ...prev, [sub.studentId]: true }))
    try {
      const payload: Record<string, unknown> = { feedback: draft.feedback }
      if (score != null) payload.score = score
      await apiRequest(`/api/v1/assignments/${grading.id}/submissions/${sub.studentId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      })
      toast.success(t.common.saved)
      const data = await loadJson<{ items?: SubmissionItem[] } | SubmissionItem[]>(
        `/api/v1/assignments/${grading.id}/submissions`
      )
      const rows = Array.isArray(data) ? data : (data.items ?? [])
      setSubmissions(rows)
      setDrafts((prev) => {
        const next = { ...prev }
        for (const s of rows) {
          next[s.studentId] = { score: s.score != null ? String(s.score) : "", feedback: s.feedback ?? "" }
        }
        return next
      })
      res.refetch()
      onChanged?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setRowSaving((prev) => ({ ...prev, [sub.studentId]: false }))
    }
  }

  const ungraded = submissions.filter((s) => s.score == null).length

  return (
    <div className="space-y-4">
      <PortalSection
        title={tp.tabAssignments}
        action={
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-4" /> {hw.newAssignment}
          </Button>
        }
      >
        {res.loading ? (
          <PortalLoading rows={4} />
        ) : res.error ? (
          <PortalError message={res.error} onRetry={res.refetch} />
        ) : items.length === 0 ? (
          <PortalEmpty title={hw.noAssignments} />
        ) : (
          <div className="space-y-2">
            {items.map((a) => (
              <div
                key={a.id}
                className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{bi(a.title, a.titleAr, locale)}</span>
                    {a.classRoom ? <Badge variant="outline">{bi(a.classRoom.name, a.classRoom.nameAr, locale)}</Badge> : null}
                    {a.subject ? <Badge variant="secondary">{bi(a.subject.name, a.subject.nameAr, locale)}</Badge> : null}
                  </div>
                  <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    {a.dueDate ? (
                      <span>
                        {hw.dueDate}: <span dir="ltr">{formatDate(a.dueDate, locale)}</span>
                      </span>
                    ) : null}
                    {a.maxScore != null ? (
                      <span>
                        {hw.maxScore}: <span dir="ltr">{a.maxScore}</span>
                      </span>
                    ) : null}
                    {a.submissionCount != null ? (
                      <span className="inline-flex items-center gap-1">
                        <ClipboardList className="size-3" />
                        {hw.submitted}: <span dir="ltr">{a.submissionCount}</span>
                      </span>
                    ) : null}
                  </div>
                </div>
                {a.canGrade !== false && (
                  <Button size="sm" variant="outline" className="shrink-0" onClick={() => openGrading(a)}>
                    {hw.gradeSubmission}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </PortalSection>

      {/* Create assignment */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{hw.newAssignment}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveAssignment} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="assignment-title">{hw.assignmentTitle}</Label>
              <Input
                id="assignment-title"
                required
                dir="ltr"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assignment-title-ar">{hw.assignmentTitleAr}</Label>
              <Input
                id="assignment-title-ar"
                dir="rtl"
                value={form.titleAr}
                onChange={(e) => setForm({ ...form, titleAr: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assignment-class">{g.selectClass}</Label>
              <Select
                value={form.classRoomId || "none"}
                onValueChange={(v) => setForm({ ...form, classRoomId: v === "none" ? "" : v, subjectId: "" })}
              >
                <SelectTrigger id="assignment-class" className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" disabled>
                    {t.common.select}
                  </SelectItem>
                  {classList.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {bi(c.name, c.nameAr, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assignment-subject">{g.selectSubject}</Label>
              <Select
                value={form.subjectId || "none"}
                onValueChange={(v) => setForm({ ...form, subjectId: v === "none" ? "" : v })}
              >
                <SelectTrigger id="assignment-subject" className="w-full">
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
            <div className="space-y-1.5">
              <Label htmlFor="assignment-due">{hw.dueDate}</Label>
              <Input
                id="assignment-due"
                type="datetime-local"
                dir="ltr"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assignment-max">{hw.maxScore}</Label>
              <Input
                id="assignment-max"
                type="number"
                min={1}
                dir="ltr"
                placeholder="100"
                value={form.maxScore}
                onChange={(e) => setForm({ ...form, maxScore: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="assignment-instructions">{hw.instructions}</Label>
              <Textarea
                id="assignment-instructions"
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={creating || !form.classRoomId || !form.subjectId}>
                {creating ? t.common.saving : t.common.create}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Grade submissions */}
      <Dialog open={grading !== null} onOpenChange={(o) => !o && setGrading(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {grading ? bi(grading.title, grading.titleAr, locale) : ""}
              <Badge variant={ungraded > 0 ? "warning" : "secondary"}>
                {hw.submitted}: <span dir="ltr">{submissions.length}</span>
              </Badge>
              {ungraded > 0 && (
                <Badge variant="warning">
                  {tp.ungradedSubmissions}: <span dir="ltr">{ungraded}</span>
                </Badge>
              )}
            </DialogTitle>
          </DialogHeader>

          {subsLoading ? (
            <PortalLoading rows={4} />
          ) : subsError ? (
            <PortalError message={subsError} onRetry={() => grading && openGrading(grading)} />
          ) : submissions.length === 0 ? (
            <PortalEmpty title={hw.noSubmissionsYet} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.common.name}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead className="w-24">{hw.score}</TableHead>
                  <TableHead>{hw.feedback}</TableHead>
                  <TableHead className="w-28 text-end">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {submissions.map((s) => {
                  const draft = drafts[s.studentId] ?? { score: "", feedback: "" }
                  return (
                    <TableRow key={s.studentId}>
                      <TableCell>
                        <div className="font-medium">
                          {locale === "ar" && s.fullNameAr ? s.fullNameAr : s.fullName}
                        </div>
                        <div className="text-muted-foreground font-mono text-xs" dir="ltr">
                          {s.studentNo}
                        </div>
                        {s.submittedAt ? (
                          <div className="text-muted-foreground mt-0.5 text-xs" dir="ltr">
                            {hw.submittedOn.replace("{date}", formatDateTime(s.submittedAt, locale))}
                          </div>
                        ) : null}
                        {grading && s.fileUrl ? (
                          <a
                            href={`/api/v1/assignments/${grading.id}/submissions/${s.studentId}/file`}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
                            data-testid="open-homework-file"
                          >
                            <FileText className="size-3.5" /> {hw.openFile}
                          </a>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Badge variant={s.score != null ? "success" : "warning"}>
                            {s.score != null ? hw.statusGraded : hw.awaitingGrading}
                          </Badge>
                          {s.late && <Badge variant="destructive">{hw.late}</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step="0.5"
                          dir="ltr"
                          aria-label={`${hw.score} — ${s.fullName}`}
                          className="w-20"
                          value={draft.score}
                          onChange={(e) => setDraft(s.studentId, { score: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <Textarea
                          rows={2}
                          aria-label={`${hw.feedback} — ${s.fullName}`}
                          className="min-w-40"
                          value={draft.feedback}
                          onChange={(e) => setDraft(s.studentId, { feedback: e.target.value })}
                        />
                      </TableCell>
                      <TableCell className="text-end">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={rowSaving[s.studentId]}
                          onClick={() => saveRow(s)}
                        >
                          {rowSaving[s.studentId] ? t.common.saving : hw.saveGrade}
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
