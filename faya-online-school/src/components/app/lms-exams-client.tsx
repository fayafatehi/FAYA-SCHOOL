"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Printer, RefreshCw, Lock } from "lucide-react"
import { formatDate, formatDateTime } from "@/lib/utils"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"
import { useT, useLocale } from "@/components/app/locale-provider"
import { ApiError, apiRequest } from "@/components/app/api-client"

export interface RefOption {
  id: string
  name: string
  nameAr: string | null
}

interface ExamListItem {
  id: string
  title: string
  titleAr: string | null
  type: string
  examDate: string
  durationMin: number
  totalScore: number
  status: string
  classRoom: { id: string; name: string; nameAr: string | null }
  subject: { name: string; nameAr: string | null }
}

interface ExamQuestionRow {
  id: string
  orderIndex: number
  points: number
  type?: string
  text?: string
  textAr?: string | null
  options?: string[]
  correctAnswer?: string | null
  autoGradable?: boolean
}

interface ExamResultRow {
  id: string
  attemptNo: number
  status: string
  score: number | null
  objectiveScore: number | null
  grade: string | null
  published: boolean
  submittedAt: string | null
  student: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }
  needsGrading: boolean
  answers?: Record<string, string>
}

interface QuestionPick {
  id: string
  type: string
  text: string
  textAr: string | null
  points: number
}

function refName(locale: string, item: { name: string; nameAr: string | null } | null | undefined): string {
  if (!item) return "—"
  return locale === "ar" && item.nameAr ? item.nameAr : item.name
}

function titleName(locale: string, item: { title: string; titleAr: string | null }): string {
  return locale === "ar" && item.titleAr ? item.titleAr : item.title
}

function fmtDate(value: string | null): string {
  if (!value) return "—"
  return new Date(value).toISOString().slice(0, 10)
}

/** ISO time → datetime-local input value, in the viewer's own time. */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

// ---------------------------------------------------------------------------
// Exams manager: create, attach questions, publish results, grade manually
// ---------------------------------------------------------------------------

export function ExamsManager({
  classes,
  subjects,
  terms,
  canManage,
  canGrade,
}: {
  classes: RefOption[]
  subjects: RefOption[]
  terms: RefOption[]
  canManage: boolean
  canGrade: boolean
}) {
  const t = useT()
  const a = t.lmsAdmin
  const { locale } = useLocale()
  const [exams, setExams] = useState<ExamListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: ExamListItem[] }>("/api/v1/exams")
      setExams(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-4" data-testid="lms-exams">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={() => setCreateOpen(true)}>+ {a.examNew}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : exams.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t.examsPortal.noExams}</p>
      ) : (
        <div className="space-y-2">
          {exams.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{titleName(locale, e)}</p>
                <p className="text-muted-foreground text-xs">
                  {refName(locale, e.subject)} · {refName(locale, e.classRoom)} · <span dir="ltr">{fmtDate(e.examDate)}</span> · <span dir="ltr">{e.durationMin}</span> {t.examsPortal.minutes} · <span dir="ltr">{e.totalScore}</span> {t.examsPortal.totalScore}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={e.status === "PUBLISHED" ? "success" : e.status === "CLOSED" ? "secondary" : "info"}>{e.status}</Badge>
                <Button size="sm" variant={selectedId === e.id ? "default" : "outline"} onClick={() => setSelectedId(selectedId === e.id ? null : e.id)}>
                  {a.examManage}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedId && <ExamDetail examId={selectedId} canManage={canManage} canGrade={canGrade} reloadExams={load} />}

      <ExamCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        classes={classes}
        subjects={subjects}
        terms={terms}
        onCreated={load}
      />
    </div>
  )
}

function ExamCreateDialog({
  open,
  onOpenChange,
  classes,
  subjects,
  terms,
  onCreated,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  classes: RefOption[]
  subjects: RefOption[]
  terms: RefOption[]
  onCreated: () => Promise<void>
}) {
  const t = useT()
  const a = t.lmsAdmin
  const { locale } = useLocale()
  const [form, setForm] = useState({
    termId: terms[0]?.id ?? "",
    classRoomId: classes[0]?.id ?? "",
    subjectId: subjects[0]?.id ?? "",
    title: "",
    titleAr: "",
    type: "QUIZ",
    examDate: new Date().toISOString().slice(0, 10),
    closesAt: "",
    maxAttempts: 1,
    durationMin: 30,
    shuffleQuestions: false,
    shuffleOptions: false,
  })
  const [bank, setBank] = useState<QuestionPick[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    apiRequest<{ items: QuestionPick[] }>("/api/v1/question-bank?pageSize=100")
      .then((d) => setBank(d.items))
      .catch((e) => toast.error((e as Error).message))
  }, [open])

  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  const save = async () => {
    setSaving(true)
    try {
      await apiRequest("/api/v1/exams", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          examDate: new Date(form.examDate).toISOString(),
          closesAt: form.closesAt ? new Date(form.closesAt).toISOString() : undefined,
          questionIds: [...picked],
        }),
      })
      toast.success(a.examCreated)
      onOpenChange(false)
      setPicked(new Set())
      await onCreated()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{a.examNew}</DialogTitle>
        </DialogHeader>
        <div className="grid max-h-[65vh] gap-3 overflow-y-auto pe-1">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label>{t.grades.selectTerm}</Label>
              <Select value={form.termId} onValueChange={(v) => setForm({ ...form, termId: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {terms.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{t.grades.selectClass}</Label>
              <Select value={form.classRoomId} onValueChange={(v) => setForm({ ...form, classRoomId: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {classes.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{t.grades.selectSubject}</Label>
              <Select value={form.subjectId} onValueChange={(v) => setForm({ ...form, subjectId: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {subjects.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>{a.examTitle}</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{a.examTitleAr}</Label>
              <Input dir="rtl" value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-1.5">
              <Label>{t.examsPortal.type}</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="QUIZ">QUIZ</SelectItem>
                  <SelectItem value="MIDTERM">MIDTERM</SelectItem>
                  <SelectItem value="FINAL">FINAL</SelectItem>
                  <SelectItem value="PRACTICE">PRACTICE</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{t.examsPortal.date}</Label>
              <Input type="date" value={form.examDate} onChange={(e) => setForm({ ...form, examDate: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{t.examsPortal.duration}</Label>
              <Input type="number" min={5} value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="exam-closes">{t.examsPortal.closesAt}</Label>
              <Input id="exam-closes" type="datetime-local" dir="ltr" value={form.closesAt} onChange={(e) => setForm({ ...form, closesAt: e.target.value })} />
              <p className="text-muted-foreground text-xs">{a.examClosesHint}</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="exam-attempts">{t.examsPortal.maxAttempts}</Label>
              <Input id="exam-attempts" type="number" min={1} max={50} value={form.maxAttempts} onChange={(e) => setForm({ ...form, maxAttempts: Number(e.target.value) })} />
            </div>
          </div>
          <div className="flex flex-wrap gap-6">
            <div className="flex items-center gap-2">
              <Switch checked={form.shuffleQuestions} onCheckedChange={(v) => setForm({ ...form, shuffleQuestions: v })} id="sq" />
              <Label htmlFor="sq">{a.examShuffleQuestions}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={form.shuffleOptions} onCheckedChange={(v) => setForm({ ...form, shuffleOptions: v })} id="so" />
              <Label htmlFor="so">{a.examShuffleOptions}</Label>
            </div>
          </div>
          <div className="grid gap-2">
            <Label>{a.examPickQuestions} (<span dir="ltr">{picked.size}</span>)</Label>
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-md border p-2">
              {bank.map((q) => (
                <label key={q.id} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm hover:bg-accent">
                  <Checkbox checked={picked.has(q.id)} onCheckedChange={() => toggle(q.id)} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{q.text}</span>
                    <span className="text-muted-foreground text-xs">{q.type} · <span dir="ltr">{q.points}pt</span></span>
                  </span>
                </label>
              ))}
              {bank.length === 0 && <p className="text-muted-foreground p-2 text-sm">{a.qbEmpty}</p>}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t.common.cancel}</Button>
          <Button onClick={save} disabled={saving || !form.title} className="gap-1.5">
            {saving && <RefreshCw className="size-3.5 animate-spin" />} {t.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ExamDetail({
  examId,
  canManage,
  canGrade,
  reloadExams,
}: {
  examId: string
  canManage: boolean
  canGrade: boolean
  reloadExams: () => Promise<void>
}) {
  const t = useT()
  const a = t.lmsAdmin
  const { locale } = useLocale()
  const [detail, setDetail] = useState<{
    exam: { id: string; title: string; titleAr: string | null; totalScore: number; status: string; closesAt: string | null; maxAttempts: number; subject: { name: string; nameAr: string | null } }
    questions: ExamQuestionRow[]
    stats: { attempts: number; submitted: number; graded: number; pendingGrading: number; average: number | null; publishedCount: number }
    canManage: boolean
  } | null>(null)
  const [results, setResults] = useState<ExamResultRow[]>([])
  const [grading, setGrading] = useState<ExamResultRow | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const d = await apiRequest<NonNullable<typeof detail>>(`/api/v1/exams/${examId}`)
      setDetail(d)
      // Only graders may read the results, and only they get the results table.
      if (canGrade) {
        const r = await apiRequest<{ items: ExamResultRow[] }>(`/api/v1/exams/${examId}/results`)
        setResults(r.items)
      }
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [examId, canGrade])

  useEffect(() => {
    void load()
  }, [load])

  if (!detail) return <p className="text-muted-foreground text-sm">…</p>

  const publishAction = async (action: "publish" | "unpublish" | "reopen") => {
    try {
      await apiRequest(`/api/v1/exams/${examId}/publish`, { method: "POST", body: JSON.stringify({ action }) })
      toast.success(a.saved)
      await load()
      await reloadExams()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const setStatus = async (status: string) => {
    try {
      await apiRequest(`/api/v1/exams/${examId}`, { method: "PATCH", body: JSON.stringify({ status }) })
      await load()
      await reloadExams()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const detach = async (questionId: string) => {
    try {
      await apiRequest(`/api/v1/exams/${examId}/questions`, { method: "DELETE", body: JSON.stringify({ questionId }) })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card className="border-primary/30">
      <CardContent className="space-y-4 px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold">{titleName(locale, detail.exam)}</h4>
            <p className="text-muted-foreground text-xs">
              {detail.exam.subject.name} · <span dir="ltr">{detail.exam.totalScore}</span> {t.examsPortal.totalScore}
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setAttachOpen(true)}>+ {a.examAttach}</Button>
              <Button size="sm" onClick={() => publishAction("publish")} disabled={detail.stats.graded === 0}>{a.examPublish}</Button>
              <Button size="sm" variant="outline" onClick={() => publishAction("unpublish")}>{a.examUnpublish}</Button>
              <Button size="sm" variant="outline" onClick={() => publishAction("reopen")}>{a.examReopen}</Button>
              {detail.exam.status !== "CLOSED" ? (
                <Button size="sm" variant="secondary" onClick={() => setStatus("CLOSED")}>{a.examClose}</Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setStatus("PUBLISHED")}>{a.examOpenAgain}</Button>
              )}
            </div>
          )}
        </div>

        {canManage && <ExamLimits key={`${detail.exam.closesAt}-${detail.exam.maxAttempts}`} exam={detail.exam} onSaved={load} />}

        <div className="flex flex-wrap gap-4 rounded-md bg-muted/40 px-3 py-2 text-xs">
          <span>{a.statAttempts}: <b dir="ltr">{detail.stats.attempts}</b></span>
          <span>{a.statPending}: <b dir="ltr">{detail.stats.pendingGrading}</b></span>
          <span>{a.statGraded}: <b dir="ltr">{detail.stats.graded}</b></span>
          <span>{a.statAverage}: <b dir="ltr">{detail.stats.average ?? "—"}</b></span>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold">{t.lms.lessons === undefined ? "Questions" : a.examQuestions} (<span dir="ltr">{detail.questions.length}</span>)</p>
          {detail.questions.map((q, i) => (
            <div key={q.id} className="flex items-center justify-between gap-2 rounded border px-3 py-1.5 text-sm">
              <span className="min-w-0 truncate"><span dir="ltr">{i + 1}.</span> {q.text} <span className="text-muted-foreground">({q.type} · <span dir="ltr">{q.points}pt</span>)</span></span>
              {canManage && (
                <Button size="sm" variant="ghost" onClick={() => detach(q.id)}>✕</Button>
              )}
            </div>
          ))}
          {detail.questions.length === 0 && <p className="text-muted-foreground text-xs">{a.examNoQuestions}</p>}
        </div>

        {canGrade && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold">{a.gradingQueue}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-xs">
                    <th className="py-1 text-start">{t.common.name}</th>
                    <th className="py-1 text-start">#</th>
                    <th className="py-1 text-start">{t.common.status}</th>
                    <th className="py-1 text-start">{t.homework.score}</th>
                    <th className="py-1 text-start">{a.examPublished}</th>
                    <th className="py-1" />
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className="py-1.5">{r.student.fullName}</td>
                      <td className="py-1.5" dir="ltr">{r.attemptNo}</td>
                      <td className="py-1.5">
                        <Badge variant={r.needsGrading ? "warning" : r.status === "GRADED" ? "success" : "info"}>{r.status}</Badge>
                      </td>
                      <td className="py-1.5" dir="ltr">{r.score !== null ? r.score : "—"}</td>
                      <td className="py-1.5">{r.published ? "✓" : "—"}</td>
                      <td className="py-1.5 text-end">
                        {(canManage || canGrade) && (
                          <Button size="sm" variant={r.needsGrading ? "default" : "outline"} onClick={() => setGrading(r)}>
                            {r.needsGrading ? a.gradeNow : a.reviewAttempt}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {results.length === 0 && (
                    <tr><td colSpan={6} className="text-muted-foreground py-2 text-center text-xs">{a.noAttempts}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CardContent>

      {attachOpen && (
        <AttachQuestionsDialog
          examId={examId}
          onOpenChange={setAttachOpen}
          onAttached={load}
        />
      )}

      {grading && (
        <GradingDialog
          examId={examId}
          result={grading}
          onOpenChange={() => setGrading(null)}
          onGraded={load}
        />
      )}
    </Card>
  )
}

/** Closing time and attempts of one exam. */
function ExamLimits({ exam, onSaved }: { exam: { id: string; closesAt: string | null; maxAttempts: number }; onSaved: () => Promise<void> }) {
  const t = useT()
  const x = t.examsPortal
  const [closesAt, setClosesAt] = useState(exam.closesAt ? toLocalInput(exam.closesAt) : "")
  const [maxAttempts, setMaxAttempts] = useState(exam.maxAttempts)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await apiRequest(`/api/v1/exams/${exam.id}`, {
        method: "PATCH",
        body: JSON.stringify({ closesAt: closesAt ? new Date(closesAt).toISOString() : undefined, maxAttempts }),
      })
      toast.success(t.lmsAdmin.saved)
      await onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-1.5 rounded-md border px-3 py-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="limit-closes">{x.closesAt}</Label>
          <Input id="limit-closes" type="datetime-local" dir="ltr" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="limit-attempts">{x.maxAttempts}</Label>
          <Input id="limit-attempts" type="number" min={1} max={50} className="w-24" value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} />
        </div>
        <Button size="sm" variant="outline" onClick={save} disabled={saving}>{t.common.save}</Button>
      </div>
      <p className="text-muted-foreground text-xs">{exam.closesAt ? null : `${x.noClosingTime}. `}{x.reopenHint}</p>
    </div>
  )
}

function AttachQuestionsDialog({
  examId,
  onOpenChange,
  onAttached,
}: {
  examId: string
  onOpenChange: (o: boolean) => void
  onAttached: () => Promise<void>
}) {
  const t = useT()
  const a = t.lmsAdmin
  const [bank, setBank] = useState<QuestionPick[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    apiRequest<{ items: QuestionPick[] }>("/api/v1/question-bank?pageSize=100")
      .then((d) => setBank(d.items))
      .catch((e) => toast.error((e as Error).message))
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      await apiRequest(`/api/v1/exams/${examId}/questions`, {
        method: "POST",
        body: JSON.stringify({ questionIds: [...picked] }),
      })
      toast.success(a.saved)
      onOpenChange(false)
      await onAttached()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{a.examAttach}</DialogTitle>
        </DialogHeader>
        <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-md border p-2">
          {bank.map((q) => (
            <label key={q.id} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm hover:bg-accent">
              <Checkbox
                checked={picked.has(q.id)}
                onCheckedChange={() => {
                  const next = new Set(picked)
                  if (next.has(q.id)) next.delete(q.id)
                  else next.add(q.id)
                  setPicked(next)
                }}
                className="mt-0.5"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{q.text}</span>
                <span className="text-muted-foreground text-xs">{q.type} · <span dir="ltr">{q.points}pt</span></span>
              </span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t.common.cancel}</Button>
          <Button onClick={save} disabled={saving || picked.size === 0}>{t.common.add}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function GradingDialog({
  examId,
  result,
  onOpenChange,
  onGraded,
}: {
  examId: string
  result: ExamResultRow
  onOpenChange: () => void
  onGraded: () => Promise<void>
}) {
  const t = useT()
  const a = t.lmsAdmin
  const [questions, setQuestions] = useState<ExamQuestionRow[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [scores, setScores] = useState<Record<string, string>>({})
  const [override, setOverride] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([
      apiRequest<{ exam: { questions: ExamQuestionRow[] }; items: ExamResultRow[] }>(`/api/v1/exams/${examId}/results?studentId=${result.student.id}`),
    ])
      .then(([d]) => {
        setQuestions(d.exam.questions)
        const mine = d.items.find((x) => x.id === result.id)
        setAnswers(mine?.answers ?? {})
      })
      .catch((e) => toast.error((e as Error).message))
  }, [examId, result])

  const manualQuestions = questions.filter((q) => !q.autoGradable)

  const save = async () => {
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        studentId: result.student.id,
        attemptNo: result.attemptNo,
        scores: Object.fromEntries(
          Object.entries(scores)
            .map(([k, v]) => [k, Number(v)])
            .filter(([, v]) => Number.isFinite(v))
        ),
      }
      if (override.trim() !== "") payload.scoreOverride = Number(override)
      await apiRequest(`/api/v1/exams/${examId}/results`, { method: "POST", body: JSON.stringify(payload) })
      toast.success(a.saved)
      onOpenChange()
      await onGraded()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onOpenChange()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{a.gradeNow} — {result.student.fullName}</DialogTitle>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-3 overflow-y-auto pe-1">
          {manualQuestions.length === 0 ? (
            <p className="text-muted-foreground text-sm">{a.noManualQuestions}</p>
          ) : (
            manualQuestions.map((q) => (
              <div key={q.id} className="grid gap-1.5 rounded-md border p-3">
                <p className="text-sm font-medium">{q.text}</p>
                <p className="text-muted-foreground rounded bg-muted/40 px-2 py-1 text-sm">
                  {answers[q.id]?.trim() || "—"}
                </p>
                <div className="flex items-center gap-2">
                  <Label className="text-xs">{t.homework.score} (0-{q.points})</Label>
                  <Input
                    type="number"
                    min={0}
                    max={q.points}
                    className="w-24"
                    value={scores[q.id] ?? ""}
                    onChange={(e) => setScores({ ...scores, [q.id]: e.target.value })}
                  />
                </div>
              </div>
            ))
          )}
          <div className="flex items-center gap-2">
            <Label className="text-xs">{a.scoreOverride}</Label>
            <Input type="number" className="w-28" value={override} onChange={(e) => setOverride(e.target.value)} placeholder="—" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onOpenChange}>{t.common.cancel}</Button>
          <Button onClick={save} disabled={saving}>{t.common.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Report cards: generate, comment, publish, print
// ---------------------------------------------------------------------------

export function ReportCardsTab({
  classes,
  terms,
  canManageGrades,
}: {
  classes: RefOption[]
  terms: RefOption[]
  canManageGrades: boolean
}) {
  const t = useT()
  const a = t.lmsAdmin
  const { locale } = useLocale()
  const [termId, setTermId] = useState(terms[0]?.id ?? "")
  const [classRoomId, setClassRoomId] = useState(classes[0]?.id ?? "")
  const [students, setStudents] = useState<{ id: string; fullName: string; fullNameAr: string | null; studentNo: string }[]>([])
  const [studentId, setStudentId] = useState("")
  const [cards, setCards] = useState<CardData[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [commentDraft, setCommentDraft] = useState<string | null>(null)
  // Fix task 5 + R2: new-version dialog state (published cards are locked).
  // The dialog shows staff the values now on the card beside the recalculated
  // ones before they confirm, and opens with the current comment filled in.
  const [versionOpen, setVersionOpen] = useState(false)
  const [versionReason, setVersionReason] = useState("")
  const [versionComment, setVersionComment] = useState("")
  const [versionPreview, setVersionPreview] = useState<VersionPreview | null>(null)
  const [versionPreviewLoading, setVersionPreviewLoading] = useState(false)

  interface VersionLine {
    classSubjectId: string
    subject: { name: string; nameAr: string | null }
    average: number
    letter: string
    weighted: boolean
  }

  interface VersionPreview {
    old: { version: number; lines: VersionLine[]; totalScore: number | null; average: number | null; rank: number | null; comment: string | null }
    new: { version: number; lines: VersionLine[]; totalScore: number; average: number; rank: number | null; comment: string | null }
  }

  interface CardData {
    id: string
    term: { id: string; name: string }
    average: number | null
    rank: number | null
    gpa: number
    letter: string
    comment: string | null
    publishedAt: string | null
    version?: { number: number; date: string } | null
    lines: { classSubjectId: string; subject: { name: string; nameAr: string | null }; average: number; letter: string; weighted: boolean }[]
    versions?: { version: number; reason: string; comment: string | null; average: number | null; publishedAt: string | null; createdAt: string }[]
  }

  useEffect(() => {
    if (!classRoomId) return
    apiRequest<{ items: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }[] }>(
      `/api/v1/students?classId=${classRoomId}&pageSize=100`
    )
      .then((d) => {
        setStudents(d.items)
        setStudentId(d.items[0]?.id ?? "")
      })
      .catch((e) => toast.error((e as Error).message))
  }, [classRoomId])

  const loadCards = useCallback(async () => {
    if (!studentId || !termId) return
    try {
      const d = await apiRequest<{ items: CardData[] }>(`/api/v1/report-cards?studentId=${studentId}&termId=${termId}`)
      setCards(d.items)
      setCommentDraft(d.items[0]?.comment ?? "")
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [studentId, termId])

  useEffect(() => {
    void loadCards()
  }, [loadCards])

  const generate = async () => {
    setBusy(true)
    try {
      const d = await apiRequest<{ generated: number; skippedPublished: number }>("/api/v1/report-cards/generate", {
        method: "POST",
        body: JSON.stringify({ termId, classRoomId }),
      })
      toast.success(
        d.skippedPublished > 0
          ? `${a.rcGenerated}: ${d.generated} · ${a.rcSkippedPublished}: ${d.skippedPublished}`
          : `${a.rcGenerated}: ${d.generated}`
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const card = cards?.[0] ?? null

  const saveComment = async () => {
    if (!card || commentDraft === null) return
    try {
      await apiRequest(`/api/v1/report-cards/${card.id}`, { method: "PATCH", body: JSON.stringify({ comment: commentDraft }) })
      toast.success(a.saved)
      await loadCards()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const setPublish = async (publish: boolean) => {
    if (!card) return
    try {
      await apiRequest(`/api/v1/report-cards/${card.id}`, { method: "PATCH", body: JSON.stringify({ publish }) })
      toast.success(a.saved)
      await loadCards()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // Fix task 5: feed published exam results and graded homework into the
  // gradebook (GradeRecords with provenance notes; idempotent).
  const feedGradebook = async () => {
    setBusy(true)
    try {
      const d = await apiRequest<{ fed: number; exams: number; homework: number }>("/api/v1/grades/feed", {
        method: "POST",
        body: JSON.stringify({ termId, classRoomId }),
      })
      toast.success(`${a.rcFed}: ${d.fed} (${a.rcFeedExams}: ${d.exams} · ${a.rcFeedHomework}: ${d.homework})`)
      await loadCards()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // Every subject on the card now or after the correction, so one that
  // disappears is shown too.
  const versionRows = ({ old, new: next }: VersionPreview) => {
    const ids = [...new Set([...next.lines, ...old.lines].map((l) => l.classSubjectId))]
    return ids.map((id) => {
      const before = old.lines.find((l) => l.classSubjectId === id)
      const after = next.lines.find((l) => l.classSubjectId === id)
      return { id, before, after, subject: (after ?? before)!.subject }
    })
  }

  const issueVersion = async () => {
    if (!card || versionReason.trim().length < 3) return
    try {
      const d = await apiRequest<{ version: number }>(`/api/v1/report-cards/${card.id}/versions`, {
        method: "POST",
        body: JSON.stringify({ reason: versionReason.trim(), comment: versionComment.trim() || null, baseVersion: versionPreview?.old.version }),
      })
      toast.success(`${a.rcNewVersionDone}: ${d.version}`)
      setVersionOpen(false)
      setVersionReason("")
      setVersionComment("")
      setVersionPreview(null)
      await loadCards()
    } catch (e) {
      if (e instanceof ApiError && e.code === "CARD_CHANGED") {
        // The box compared with an older version: show the new one instead.
        toast.error(a.rcCardChanged)
        setVersionOpen(false)
        await loadCards()
        return
      }
      toast.error((e as Error).message)
    }
  }

  // R2: open the box with the current comment filled in and the old/new
  // comparison loaded from the preview endpoint.
  const openVersionDialog = () => {
    if (!card) return
    setVersionReason("")
    setVersionComment(card.comment ?? "")
    setVersionPreview(null)
    setVersionOpen(true)
    setVersionPreviewLoading(true)
    apiRequest<VersionPreview>(`/api/v1/report-cards/${card.id}/versions/preview`)
      .then(setVersionPreview)
      .catch((e) => {
        toast.error((e as Error).message)
        setVersionOpen(false)
      })
      .finally(() => setVersionPreviewLoading(false))
  }

  return (
    <div className="space-y-4" data-testid="lms-report-cards">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label>{t.grades.selectTerm}</Label>
          <Select value={termId} onValueChange={setTermId}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {terms.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>{t.grades.selectClass}</Label>
          <Select value={classRoomId} onValueChange={setClassRoomId}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {classes.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {canManageGrades && (
          <>
            <Button onClick={generate} disabled={busy || !termId || !classRoomId}>{a.rcGenerate}</Button>
            <Button variant="outline" onClick={feedGradebook} disabled={busy || !termId || !classRoomId} data-testid="feed-gradebook">
              {a.rcFeed}
            </Button>
          </>
        )}
        <div className="grid gap-1.5">
          <Label>{t.common.name}</Label>
          <Select value={studentId} onValueChange={setStudentId}>
            <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {students.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.fullName} <span dir="ltr">({s.studentNo})</span></SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {!card ? (
        <p className="text-muted-foreground text-sm">{a.rcNone}</p>
      ) : (
        <Card>
          <CardContent className="space-y-4 px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-4 text-sm">
                <span>{a.rcAverage}: <b dir="ltr">{card.average !== null ? card.average.toFixed(1) : "—"}</b></span>
                <span>{a.rcRank}: <b dir="ltr">{card.rank ?? "—"}</b></span>
                <span>{a.rcGpa}: <b dir="ltr">{card.gpa.toFixed(2)}</b></span>
                <span>{a.rcLetter}: <b>{card.letter}</b></span>
                <Badge variant={card.publishedAt ? "success" : "warning"}>
                  {card.publishedAt ? a.rcPublished : a.rcUnpublished}
                </Badge>
                {card.version && (
                  <Badge variant="outline" data-testid="card-version">
                    {a.rcVersionLabel} {card.version.number} · {formatDate(card.version.date, locale)}
                  </Badge>
                )}
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" asChild>
                  <a href={`/portal/report-cards/${card.id}/print`} target="_blank" rel="noreferrer">
                    <Printer className="size-3.5" /> {t.common.print}
                  </a>
                </Button>
                {canManageGrades &&
                  (card.publishedAt ? (
                    // Fix task 5: published cards are locked — a correction
                    // is issued as a new version with a reason.
                    <Button size="sm" variant="outline" data-testid="new-version" onClick={openVersionDialog}>
                      <Lock className="size-3.5" /> {a.rcNewVersion}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => setPublish(true)}>{a.rcPublishAction}</Button>
                  ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-xs">
                    <th className="py-1 text-start">{t.grades.selectSubject}</th>
                    <th className="py-1 text-end">{t.grades.studentAverage}</th>
                    <th className="py-1 text-start">{a.rcLetter}</th>
                    <th className="py-1 text-start">{a.rcWeighted}</th>
                  </tr>
                </thead>
                <tbody>
                  {card.lines.map((l) => (
                    <tr key={l.classSubjectId} className="border-t">
                      <td className="py-1.5">{refName(locale, l.subject)}</td>
                      <td className="py-1.5 text-end" dir="ltr">{l.average.toFixed(1)}</td>
                      <td className="py-1.5">{l.letter}</td>
                      <td className="py-1.5">{l.weighted ? "✓" : "—"}</td>
                    </tr>
                  ))}
                  {card.lines.length === 0 && (
                    <tr><td colSpan={4} className="text-muted-foreground py-2 text-center text-xs">{t.grades.noRecords}</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {canManageGrades && (
              <div className="grid gap-2">
                <Label>{a.rcComment}</Label>
                <Textarea
                  rows={3}
                  value={commentDraft ?? ""}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  disabled={!!card.publishedAt}
                />
                {card.publishedAt && (
                  <p className="text-muted-foreground flex items-center gap-1.5 text-xs" data-testid="card-locked">
                    <Lock className="size-3.5" /> {a.rcLocked}
                  </p>
                )}
                {!card.publishedAt && (
                  <div>
                    <Button size="sm" onClick={saveComment}>{t.common.save}</Button>
                  </div>
                )}
              </div>
            )}

            {card.versions && card.versions.length > 0 && (
              <div className="grid gap-1.5">
                <Label className="text-muted-foreground text-xs">{a.rcVersions}</Label>
                <ul className="space-y-1 text-xs" data-testid="card-versions">
                  {card.versions.map((v) => (
                    <li key={v.version} className="flex flex-wrap items-center gap-x-2">
                      <Badge variant="outline" className="shrink-0">v{v.version}</Badge>
                      <span className="min-w-0 truncate">{v.reason}</span>
                      <span className="text-muted-foreground" dir="ltr">{formatDateTime(v.createdAt, locale)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Fix task 5 + R2: new-version dialog — required reason, old vs
                new values side by side, current comment prefilled. */}
            <Dialog open={versionOpen} onOpenChange={setVersionOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>{a.rcNewVersion}</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  {versionPreviewLoading && <p className="text-muted-foreground text-sm">{a.rcVersionLoading}</p>}
                  {versionPreview && (
                    <div className="overflow-x-auto rounded-lg border" data-testid="version-preview">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-muted-foreground border-b text-xs">
                            <th className="p-2 text-start font-medium">{t.grades.selectSubject}</th>
                            <th className="p-2 text-end font-medium">{a.rcVersionOld}</th>
                            <th className="p-2 text-end font-medium">{a.rcVersionNew}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {versionRows(versionPreview).map(({ subject, id, before, after }) => (
                            <tr key={id} className="border-t">
                              <td className="p-2">{refName(locale, subject)}</td>
                              <td className="p-2 text-end" dir="ltr">{before ? before.average.toFixed(1) : "—"}</td>
                              <td className="p-2 text-end">
                                {after ? (
                                  <span dir="ltr">
                                    <span className={before?.average !== after.average ? "font-semibold" : "text-muted-foreground"}>{after.average.toFixed(1)}</span>
                                    <span className="text-muted-foreground ms-1">({after.letter})</span>
                                  </span>
                                ) : (
                                  // On the card now, but its grades are gone from the gradebook.
                                  <span className="font-semibold">{a.rcVersionRemoved}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                          <tr className="border-t bg-muted/30">
                            <td className="p-2 font-medium">{a.rcAverage}</td>
                            <td className="p-2 text-end" dir="ltr">{versionPreview.old.average !== null ? versionPreview.old.average.toFixed(1) : "—"}</td>
                            <td className="p-2 text-end" dir="ltr">
                              <span className={versionPreview.old.average !== versionPreview.new.average ? "font-semibold" : ""}>
                                {versionPreview.new.average.toFixed(1)}
                              </span>
                            </td>
                          </tr>
                          <tr className="border-t">
                            <td className="p-2">{a.rcRank}</td>
                            <td className="p-2 text-end" dir="ltr">{versionPreview.old.rank ?? "—"}</td>
                            <td className="p-2 text-end" dir="ltr">{versionPreview.new.rank ?? "—"}</td>
                          </tr>
                          <tr className="border-t">
                            <td className="p-2">{a.rcVersionTotal}</td>
                            <td className="p-2 text-end" dir="ltr">{versionPreview.old.totalScore ?? "—"}</td>
                            <td className="p-2 text-end" dir="ltr">{versionPreview.new.totalScore}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="rc-version-reason">{a.rcVersionReason}</Label>
                    <Textarea
                      id="rc-version-reason"
                      rows={3}
                      value={versionReason}
                      onChange={(e) => setVersionReason(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="rc-version-comment">{a.rcComment}</Label>
                    <Textarea
                      id="rc-version-comment"
                      rows={3}
                      value={versionComment}
                      onChange={(e) => setVersionComment(e.target.value)}
                      data-testid="version-comment"
                    />
                    <p className="text-muted-foreground text-xs">{a.rcVersionCommentKept}</p>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setVersionOpen(false)}>{t.common.cancel}</Button>
                  <Button onClick={issueVersion} disabled={versionReason.trim().length < 3 || !versionPreview} data-testid="issue-version">{a.rcNewVersion}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Analytics: class performance overview
// ---------------------------------------------------------------------------

interface AnalyticsData {
  overall: { average: number | null; gpa: number | null }
  subjects: {
    classSubjectId: string
    subject: { id: string; name: string; nameAr: string | null }
    weighted: boolean
    studentCount: number
    classAverage: number | null
    classGpa: number | null
    distribution: Record<string, number>
  }[]
  exams: { id: string; title: string; titleAr: string | null; totalScore: number; gradedCount: number; average: number | null; averagePct: number | null }[]
}

export function AnalyticsTab({ classes, terms }: { classes: RefOption[]; terms: RefOption[] }) {
  const t = useT()
  const a = t.lmsAdmin
  const { locale } = useLocale()
  const [termId, setTermId] = useState(terms[0]?.id ?? "")
  const [classRoomId, setClassRoomId] = useState(classes[0]?.id ?? "")
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!termId || !classRoomId) return
    setLoading(true)
    try {
      const d = await apiRequest<AnalyticsData>(`/api/v1/grades/analytics?termId=${termId}&classRoomId=${classRoomId}`)
      setData(d)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [termId, classRoomId])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-4" data-testid="lms-analytics">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label>{t.grades.selectTerm}</Label>
          <Select value={termId} onValueChange={setTermId}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {terms.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>{t.grades.selectClass}</Label>
          <Select value={classRoomId} onValueChange={setClassRoomId}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {classes.map((x) => <SelectItem key={x.id} value={x.id}>{refName(locale, x)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={load} disabled={loading}>{a.anRefresh}</Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : !data ? null : (
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap gap-6 px-4 py-3 text-sm">
              <span>{a.anOverall}: <b dir="ltr">{data.overall.average !== null ? data.overall.average.toFixed(1) : "—"}</b></span>
              <span>{a.rcGpa}: <b dir="ltr">{data.overall.gpa !== null ? data.overall.gpa.toFixed(2) : "—"}</b></span>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.subjects.map((s) => (
              <Card key={s.classSubjectId}>
                <CardContent className="space-y-2 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <h5 className="truncate text-sm font-semibold">{refName(locale, s.subject)}</h5>
                    {s.weighted && <Badge variant="info">{a.anWeighted}</Badge>}
                  </div>
                  <p className="text-sm">
                    {a.anClassAverage}: <b dir="ltr">{s.classAverage !== null ? s.classAverage.toFixed(1) : "—"}</b>
                    <span className="text-muted-foreground"> · <span dir="ltr">{s.studentCount}</span> {a.anStudents}</span>
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(s.distribution).map(([letter, count]) => (
                      <Badge key={letter} variant="secondary">{letter}: <span dir="ltr">{count}</span></Badge>
                    ))}
                    {Object.keys(s.distribution).length === 0 && (
                      <span className="text-muted-foreground text-xs">{t.grades.noRecords}</span>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardContent className="px-4 py-3">
              <h5 className="mb-2 text-sm font-semibold">{a.anExams}</h5>
              <div className="space-y-1.5 text-sm">
                {data.exams.map((e) => (
                  <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-1.5 last:border-0">
                    <span>{titleName(locale, e)}</span>
                    <span className="text-muted-foreground" dir="ltr">
                      {e.gradedCount > 0 ? `${e.average ?? "—"} / ${e.totalScore} (${e.averagePct ?? "—"}%)` : "—"}
                    </span>
                  </div>
                ))}
                {data.exams.length === 0 && <p className="text-muted-foreground text-xs">{t.examsPortal.noExams}</p>}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
