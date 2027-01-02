"use client"

// T3: the import screen. Two ways in (a CSV file, or cells pasted from
// Excel/Sheets), the trial run first — always — with the first three rows
// shown and the faults listed per row, then the import with the counts.
// The content of the file never leaves this screen except to the import
// route, and nothing is stored or logged but the kind and the counts.
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { FileInput, Download, ClipboardPaste } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

type Kind = "classes" | "fees" | "staff" | "students" | "guardians"
const KINDS: Kind[] = ["classes", "fees", "staff", "students", "guardians"]

interface RowFault {
  line: number
  column: string
  message: string
}
interface RowResult {
  line: number
  status: "new" | "exists" | "fault"
  faults: RowFault[]
  differs?: string[]
}
interface TrialAnswer {
  kind: Kind
  schoolYear: { name: string; nameAr: string }
  delimiter: string
  unknownColumns: string[]
  preview: string[][]
  counts: { new: number; exists: number; faults: number }
  rows: RowResult[]
}
interface PastJob {
  id: string
  importNo: string
  kind: string
  counts: string
  status: string
  reason: string | null
  createdAt: string
}

interface UndoRow {
  model: string
  recordId: string
  canGo: boolean
  reason: string
}
interface UndoPreviewData {
  jobId: string
  importNo: string
  go: UndoRow[]
  stay: UndoRow[]
}

export function ImportClient({ can }: { can: Record<Kind, boolean> }) {
  const t = useT()
  const im = t.import
  const { locale } = useLocale()
  const available = KINDS.filter((k) => can[k])
  const [kind, setKind] = useState<Kind>(available[0])
  const [text, setText] = useState("")
  const [fileBytes, setFileBytes] = useState<string | null>(null)
  const [fileName, setFileName] = useState("")
  const [trial, setTrial] = useState<TrialAnswer | null>(null)
  const [busy, setBusy] = useState(false)
  const [onlyGood, setOnlyGood] = useState(false)
  const [past, setPast] = useState<PastJob[]>([])
  // T5: the take-back — preview first, then the confirmed take with a reason.
  const [undoPreview, setUndoPreview] = useState<UndoPreviewData | null>(null)
  const [undoBusy, setUndoBusy] = useState(false)
  const [undoReason, setUndoReason] = useState("")

  const loadPast = useCallback(async () => {
    try {
      const data = await apiRequest<{ items: PastJob[] }>(`/api/v1/import/${kind}`)
      setPast(data.items ?? [])
    } catch {
      setPast([])
    }
  }, [kind])

  useEffect(() => {
    void loadPast()
    setTrial(null)
    setText("")
    setFileBytes(null)
    setFileName("")
    setOnlyGood(false)
  }, [kind, loadPast])

  async function onFile(f: File) {
    if (f.name.toLowerCase().endsWith(".xlsx") || f.name.toLowerCase().endsWith(".xls")) {
      toast.error(im.xlsxMessage)
      return
    }
    const buf = await f.arrayBuffer()
    const bytes = new Uint8Array(buf)
    if (bytes.byteLength > 2 * 1024 * 1024) {
      toast.error(im.tooBig)
      return
    }
    setFileBytes(btoa(String.fromCharCode(...bytes)))
    setFileName(f.name)
    setText("")
    setTrial(null)
  }

  function onPaste(v: string) {
    setText(v)
    setFileBytes(null)
    setFileName("")
    setTrial(null)
  }

  async function runTrial() {
    setBusy(true)
    try {
      const res = await apiRequest<TrialAnswer>(`/api/v1/import/${kind}`, {
        method: "POST",
        body: JSON.stringify({ bytesBase64: fileBytes ?? undefined, text: fileBytes ? undefined : text, mode: "trial" }),
      })
      setTrial(res)
      toast.success(im.trialDone)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    if (!trial) return
    setBusy(true)
    try {
      const res = await apiRequest<{ importNo: string; counts: { new: number; exists: number; faults: number; skipped: number } }>(`/api/v1/import/${kind}`, {
        method: "POST",
        body: JSON.stringify({
          bytesBase64: fileBytes ?? undefined,
          text: fileBytes ? undefined : text,
          mode: "commit",
          expected: trial.counts,
          onlyGood,
        }),
      })
      toast.success(`${im.importDone}: ${res.importNo} (${im.newCount}: ${res.counts.new})`)
      setTrial(null)
      loadPast()
    } catch (err) {
      if (err instanceof ApiError && err.code === "CHANGED") {
        toast.error(im.changed)
        const details = (err.details ?? {}) as { counts?: { new: number; exists: number; faults: number } }
        if (details.counts) setTrial({ ...trial, counts: details.counts })
      } else {
        toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
      }
    } finally {
      setBusy(false)
    }
  }

  function downloadFaults() {
    if (!trial) return
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    const header = "line,status,column,fault"
    const rows: string[] = []
    for (const r of trial.rows) {
      if (r.status === "fault") {
        for (const f of r.faults) rows.push([String(r.line), "fault", esc(f.column), esc(f.message)].join(","))
      } else if (r.status === "exists" && r.differs?.length) {
        rows.push([String(r.line), "exists", "", esc(r.differs.join("; "))].join(","))
      }
    }
    const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `import-faults-${kind}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const statusBadge = (st: string) =>
    st === "DONE" ? "success" : st.includes("TAKEN_BACK") ? "warning" : "secondary"

  async function startUndo(job: PastJob) {
    setUndoBusy(true)
    try {
      const preview = await apiRequest<UndoPreviewData>("/api/v1/import/undo", {
        method: "POST",
        body: JSON.stringify({ jobId: job.id, mode: "preview" }),
      })
      setUndoPreview(preview)
      setUndoReason("")
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setUndoBusy(false)
    }
  }

  async function confirmUndo() {
    if (!undoPreview) return
    if (undoReason.trim().length < 3) {
      toast.error(im.undoNeedsReason)
      return
    }
    setUndoBusy(true)
    try {
      const res = await apiRequest<{ importNo: string; status: string; go: number; stay: number }>("/api/v1/import/undo", {
        method: "POST",
        body: JSON.stringify({
          jobId: undoPreview.jobId,
          mode: "confirm",
          reason: undoReason.trim(),
          // The plan this dialog showed: the take-back answers 409 CHANGED
          // when the records no longer agree with it.
          expected: {
            go: undoPreview.go.map((r) => ({ model: r.model, recordId: r.recordId })),
            stay: undoPreview.stay.map((r) => ({ model: r.model, recordId: r.recordId })),
          },
        }),
      })
      toast.success(`${im.undoDone}: ${res.importNo} (${res.status})`)
      setUndoPreview(null)
      loadPast()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.common.errorGeneric)
    } finally {
      setUndoBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title={im.title} subtitle={im.subtitle} />
      <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
        <TabsList className="flex-wrap">
          {KINDS.map((k) => (
            <TabsTrigger key={k} value={k} disabled={!can[k]}>
              {im.kind[k]}
            </TabsTrigger>
          ))}
        </TabsList>
        {KINDS.map((k) => (
          <TabsContent key={k} value={k} className="space-y-3">
            {!can[k] ? (
              <p className="text-muted-foreground text-sm">{im.notAllowed}</p>
            ) : (
              <Card data-testid={`import-${k}`}>
                <CardHeader>
                  <CardTitle className="text-base flex flex-wrap items-center justify-between gap-2">
                    {im.kind[k]}
                    <Button asChild variant="outline" size="sm">
                      <a href={`/templates/${k}.csv`} download>
                        <Download className="size-3.5" /> {im.template}
                      </a>
                    </Button>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label2>{im.file}</Label2>
                    <Input type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f) }} />
                    {fileName && <p className="text-muted-foreground text-xs">{fileName}</p>}
                    <p className="text-muted-foreground text-xs">{im.xlsxMessage}</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label2>
                      <ClipboardPaste className="inline size-3.5" /> {im.paste}
                    </Label2>
                    <textarea
                      className="min-h-32 w-full rounded-md border bg-background p-2 text-sm"
                      value={text}
                      onChange={(e) => onPaste(e.target.value)}
                      placeholder={im.pasteHint}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button onClick={runTrial} disabled={busy || (!fileBytes && !text.trim())}>
                      <FileInput className="size-4" /> {im.trial}
                    </Button>
                    {trial && trial.counts.faults > 0 && (
                      <label className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" checked={onlyGood} onChange={(e) => setOnlyGood(e.target.checked)} />
                        {im.onlyGood}: {trial.counts.faults} {im.stayOut}
                      </label>
                    )}
                    {trial && (
                      <Button onClick={runImport} disabled={busy}>
                        {im.importNow}
                      </Button>
                    )}
                    {trial && trial.counts.faults > 0 && (
                      <Button variant="ghost" size="sm" onClick={downloadFaults}>
                        {im.downloadFaults}
                      </Button>
                    )}
                  </div>

                  {trial && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2 text-sm">
                        <Badge variant="success">{im.newCount}: {trial.counts.new}</Badge>
                        <Badge variant="secondary">{im.existsCount}: {trial.counts.exists}</Badge>
                        <Badge variant="destructive">{im.faultsCount}: {trial.counts.faults}</Badge>
                        <Badge variant="outline">{im.schoolYear}: {locale === "ar" ? trial.schoolYear.nameAr : trial.schoolYear.name}</Badge>
                      </div>
                      {trial.unknownColumns.length > 0 && (
                        <p className="text-amber-700 dark:text-amber-400 text-sm">
                          {im.unknownColumns}: {trial.unknownColumns.join(", ")}
                        </p>
                      )}
                      <div>
                        <p className="text-muted-foreground mb-1 text-xs font-medium">{im.firstRows}</p>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <tbody>
                              {trial.preview.map((row, i) => (
                                <tr key={i} className="border-b last:border-0">
                                  {row.map((c, j) => (
                                    <td key={j} className="p-1.5">{c}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <p className="text-muted-foreground mt-1 text-xs">{im.namesLookRight}</p>
                      </div>
                      {trial.rows.some((r) => r.faults.length > 0) && (
                        <div>
                          <p className="text-muted-foreground mb-1 text-xs font-medium">{im.faultsList}</p>
                          <div className="max-h-64 space-y-1 overflow-y-auto">
                            {trial.rows.filter((r) => r.faults.length > 0).map((r) => (
                              <div key={r.line} className="rounded-md border bg-destructive/5 p-2 text-xs">
                                <span className="font-mono" dir="ltr">{im.line}: {r.line}</span>
                                {r.faults.map((f, i) => (
                                  <div key={i}>
                                    {f.column && <span className="font-medium">{f.column}: </span>}
                                    {f.message}
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </TabsContent>
        ))}
      </Tabs>

      <Card className="py-0">
        <CardHeader>
          <CardTitle className="text-base">{im.pastTitle}</CardTitle>
        </CardHeader>
        <CardContent className="py-0">
          {past.length === 0 ? (
            <p className="text-muted-foreground px-3 pb-3 text-sm">{im.pastEmpty}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-xs">
                  <th className="p-2 text-start font-medium">{im.importNo}</th>
                  <th className="p-2 text-start font-medium">{im.kindCol ?? "Kind"}</th>
                  <th className="p-2 text-start font-medium">{t.common.date}</th>
                  <th className="p-2 text-start font-medium">{t.common.status}</th>
                  <th className="p-2 text-start font-medium">{im.countsCol}</th>
                  <th className="p-2 text-start font-medium">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {past.map((j) => (
                  <tr key={j.id} className="border-b last:border-0">
                    <td className="p-2 font-mono text-xs" dir="ltr">{j.importNo}</td>
                    <td className="p-2">{im.kind[j.kind as Kind] ?? j.kind}</td>
                    <td className="p-2" dir="ltr">{formatDateTime(j.createdAt, locale)}</td>
                    <td className="p-2">
                      <Badge variant={statusBadge(j.status)}>{j.status}</Badge>
                      {j.reason && <span className="text-muted-foreground ms-2 text-xs">{j.reason}</span>}
                    </td>
                    <td className="p-2 text-xs" dir="ltr">{j.counts}</td>
                    <td className="p-2">
                      {j.status === "DONE" && can[j.kind as Kind] && (
                        <Button size="sm" variant="outline" className="text-destructive" onClick={() => startUndo(j)}>
                          {im.takeBack}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* T5: the take-back — what goes, what stays, and the reason. */}
      <Dialog open={!!undoPreview} onOpenChange={(o) => !o && setUndoPreview(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{im.takeBack}: {undoPreview?.importNo}</DialogTitle>
          </DialogHeader>
          {undoPreview && (
            <div className="space-y-2 text-sm">
              <p className="text-muted-foreground text-xs">{im.undoHint}</p>
              <div>
                <p className="text-xs font-medium">{im.undoGoes}: {undoPreview.go.length}</p>
                <div className="max-h-32 overflow-y-auto space-y-0.5">
                  {undoPreview.go.map((r, i) => (
                    <p key={i} className="text-xs">{r.model}</p>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-medium">{im.undoStays}: {undoPreview.stay.length}</p>
                <div className="max-h-32 overflow-y-auto space-y-0.5">
                  {undoPreview.stay.map((r, i) => (
                    <p key={i} className="text-xs text-muted-foreground">{r.model}: {r.reason}</p>
                  ))}
                </div>
              </div>
              <Input value={undoReason} onChange={(e) => setUndoReason(e.target.value)} placeholder={im.undoReason} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setUndoPreview(null)}>{t.common.cancel}</Button>
            <Button variant="destructive" disabled={undoBusy} onClick={confirmUndo}>{im.undoConfirm}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Label2({ children }: { children: React.ReactNode }) {
  return <p className="text-sm font-medium">{children}</p>
}
