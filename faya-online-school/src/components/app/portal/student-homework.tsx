"use client"

import { useRef, useState, type ChangeEvent, type FormEvent } from "react"
import { FileUp, Send } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { SubmissionBadge } from "@/components/app/portal/student-overview"
import {
  DateText,
  MAX_UPLOAD_MB,
  asItems,
  isLate,
  pick,
  postForm,
  refName,
  validateUploadFile,
  type AssignmentItem,
} from "@/components/app/portal/student-shared"

function submissionInfo(a: AssignmentItem) {
  const sub = a.mySubmission
  const late = sub ? isLate(a.dueDate, sub.submittedAt) : false
  const graded = sub?.status === "GRADED"
  const pending = sub?.status === "PENDING"
  return { sub, late, graded, pending }
}

/** Homework tab: my class assignments with submission + resubmit (multipart). */
export function StudentHomework() {
  const t = useT()
  const h = t.homework
  const { locale } = useLocale()

  const assignments = usePortalResource(async () => asItems<AssignmentItem>(await loadJson("/api/v1/assignments")))
  const [target, setTarget] = useState<AssignmentItem | null>(null)
  const items = assignments.data ?? []

  if (assignments.loading) return <PortalLoading rows={4} />
  if (assignments.error) return <PortalError message={assignments.error} onRetry={assignments.refetch} />
  if (items.length === 0) return <PortalEmpty title={h.noAssignments} />

  return (
    <>
      <div className="space-y-3" data-testid="student-homework">
        {items.map((a) => {
          const { sub, late, graded, pending } = submissionInfo(a)
          return (
            <PortalSection key={a.id} title={refName(locale, a.subject)}>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold">{pick(locale, a.title, a.titleAr)}</h4>
                    <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {a.dueDate && (
                        <span>
                          {h.dueDate}: <DateText date={a.dueDate} time locale={locale} />
                        </span>
                      )}
                      <span>
                        {h.maxScore}: <span dir="ltr">{a.maxScore}</span>
                      </span>
                    </div>
                    {a.description ? <p className="text-muted-foreground mt-2 text-xs whitespace-pre-line">{a.description}</p> : null}
                  </div>
                  <SubmissionBadge status={sub?.status ?? ""} late={late} notSubmittedLabel={h.notSubmitted} />
                </div>

                {sub ? (
                  <div className="bg-muted/50 rounded-md border px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">{h.mySubmission}</span>
                      {sub.submittedAt && (
                        <span>
                          {h.submittedOn.replace("{date}", "")}
                          <DateText date={sub.submittedAt} time locale={locale} />
                        </span>
                      )}
                      {late && <Badge variant="warning">{h.submittedLate}</Badge>}
                    </div>
                    {graded && (
                      <div className="mt-2 space-y-1">
                        <div>
                          <span className="text-muted-foreground">{h.score}: </span>
                          <span className="font-display font-bold" dir="ltr">
                            {sub.score ?? 0}/{a.maxScore}
                          </span>
                        </div>
                        {sub.feedback && (
                          <div>
                            <span className="text-muted-foreground">{h.feedback}: </span>
                            <span>{sub.feedback}</span>
                          </div>
                        )}
                      </div>
                    )}
                    {sub.fileUrl && (
                      <div className="mt-1">
                        <span className="text-muted-foreground">{h.currentFile}: </span>
                        <span dir="ltr" className="break-all">
                          {sub.fileUrl.split(/[\\/]/).pop()}
                        </span>
                      </div>
                    )}
                    {pending && (
                      <div className="mt-1">
                        <Badge variant="warning">{h.awaitingGrading}</Badge>
                      </div>
                    )}
                  </div>
                ) : null}

                <div className="flex gap-2">
                  <Button size="sm" onClick={() => setTarget(a)}>
                    <FileUp className="size-4" /> {sub ? h.resubmit : h.submit}
                  </Button>
                </div>
              </div>
            </PortalSection>
          )
        })}
      </div>

      <SubmitDialog
        assignment={target}
        onClose={() => setTarget(null)}
        onSubmitted={() => {
          setTarget(null)
          assignments.refetch()
        }}
      />
    </>
  )
}

function SubmitDialog({
  assignment,
  onClose,
  onSubmitted,
}: {
  assignment: AssignmentItem | null
  onClose: () => void
  onSubmitted: () => void
}) {
  const t = useT()
  const h = t.homework
  const docs = t.documents
  const { locale } = useLocale()

  const [content, setContent] = useState("")
  const [file, setFile] = useState<File | null>(null)
  /** M5: the student asked to remove the previously handed-in file. */
  const [removeFile, setRemoveFile] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // reset local state whenever a different assignment is opened
  const [lastId, setLastId] = useState<string | null>(null)
  if (assignment && assignment.id !== lastId) {
    setLastId(assignment.id)
    setContent(assignment.mySubmission?.content ?? "")
    setFile(null)
    setRemoveFile(false)
    setFileError(null)
  }

  const resubmit = !!assignment?.mySubmission
  const currentFileName = assignment?.mySubmission?.fileUrl?.split(/[\\/]/).pop() ?? ""
  // A kept server-side file counts: empty text with a kept file is valid.
  const keptFile = resubmit && !!currentFileName && !removeFile

  function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null
    setFileError(null)
    const result = validateUploadFile(f)
    if (result === "TOO_LARGE") {
      setFileError(`${docs.fileHint} (≤ ${MAX_UPLOAD_MB} MB)`)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ""
      return
    }
    if (result === "BAD_TYPE") {
      setFileError(docs.fileHint)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ""
      return
    }
    setFile(f)
    if (f) setRemoveFile(false)
  }

  function confirmResubmit(): boolean {
    // plain confirm — warns the previous grading is reset
    if (resubmit && assignment?.mySubmission?.status === "GRADED") {
      return window.confirm(`${h.resubmit} — ${h.awaitingGrading}`)
    }
    return true
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!assignment) return
    if (!confirmResubmit()) return
    if (!content.trim() && !file && !keptFile) {
      toast.error(h.contentPlaceholder)
      return
    }
    setSaving(true)
    try {
      const form = new FormData()
      if (content.trim()) form.append("content", content.trim())
      if (removeFile && !file) form.append("removeFile", "1")
      if (file) form.append("file", file)
      const res = await postForm<{ submittedAt: string; late: boolean }>(`/api/v1/assignments/${assignment.id}/submissions`, form)
      if (res?.late) toast.success(`${h.submitSuccess} · ${h.submittedLate}`)
      else toast.success(h.submitSuccess)
      onSubmitted()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!assignment} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{resubmit ? h.resubmit : h.submit}</DialogTitle>
          <DialogDescription>
            {assignment ? pick(locale, assignment.title, assignment.titleAr) : ""} ·{" "}
            {assignment ? `${h.maxScore}: ${assignment.maxScore}` : ""}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="hw-content">{h.mySubmission}</Label>
            <Textarea
              id="hw-content"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={h.contentPlaceholder}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hw-file">{h.attachFile}</Label>
            <Input id="hw-file" type="file" ref={inputRef} accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt" onChange={handleFile} />
            <p className="text-muted-foreground text-xs">{docs.fileHint}</p>
            {fileError && <p className="text-destructive text-xs">{fileError}</p>}
            {file && (
              <p className="text-muted-foreground truncate text-xs" dir="ltr">
                {file.name}
              </p>
            )}
            {!file && resubmit && currentFileName && !removeFile && (
              <div className="flex items-center gap-2 text-xs" data-testid="current-homework-file">
                <span className="text-muted-foreground">
                  {h.currentFile}: <span dir="ltr">{currentFileName}</span>
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => setRemoveFile(true)}>
                  {h.removeFile}
                </Button>
              </div>
            )}
            {!file && resubmit && removeFile && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-destructive">{h.fileWillBeRemoved}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setRemoveFile(false)}>
                  {h.keepFile}
                </Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={saving || !!fileError}>
              <Send className="size-4" /> {saving ? t.common.saving : h.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
