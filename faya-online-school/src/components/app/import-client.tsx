"use client"

// T3: the import screen. Two ways in (a CSV file, or cells pasted from Excel
// or Google Sheets), and the trial run always first. The screen shows the
// first rows, every fault, what differs, and the questions only staff can
// answer. The content of the file goes nowhere but to the import route.
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { FileInput, Download, ClipboardPaste } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { toCsv } from "@/lib/csv"
import type { Choices, Counts, GuardianQuestion, Note, PersonInfo, RowResult, Trial } from "@/lib/import/core"
import { IMPORT_KINDS as KINDS, type ImportKind } from "@/lib/import/permissions"
import { buildImportBody, buildTrialBody, buildUndoBody, type Source } from "@/lib/import/screen"
import { columnText, importText, modelText } from "@/lib/import/texts"
import type { UndoPreview, UndoRow } from "@/lib/import/undo"
import { parseDateValue } from "@/lib/import/values"
import { formatDateTime } from "@/lib/utils"

type TrialAnswer = Omit<Trial, "plan"> & { kind: ImportKind; schoolYear: { name: string; nameAr: string } | null }

interface PastJob {
  id: string
  importNo: string
  kind: string
  counts: string
  status: string
  reason: string | null
  createdAt: string
}

const EMPTY: Source = { bytes: null, text: "" }
const SHOWN_ROWS = 200

/** A sentence of the server in the reader's language. */
export function noteText(n: Note, locale: string): string {
  const params = n.code === "DIFFERS" ? { ...n.params, column: columnText(String(n.params.column), locale) } : n.params
  const text = importText(n.code, params, locale)
  return n.column && n.code !== "DIFFERS" ? `${columnText(n.column, locale)}: ${text}` : text
}

/** Why a record stays, in the reader's language. */
export function stayText(r: UndoRow, locale: string): string {
  if (!r.code) return ""
  const value = r.uses.map((u) => `${modelText(u.model, locale)} (${u.count})`).join(locale === "ar" ? "، " : ", ")
  return importText(r.code, { value }, locale)
}

/** The faults and the differences as a CSV. toCsv keeps a formula as text. */
export function faultsCsv(rows: RowResult[], locale: string, head: string[]): string {
  const lines: (string | number)[][] = []
  for (const r of rows) {
    for (const f of r.faults) lines.push([r.line, f.column ? columnText(f.column, locale) : "", importText(f.code, f.params, locale)])
    if (r.status === "exists") for (const d of r.differs) lines.push([r.line, columnText(d.column, locale), noteText(d, locale)])
  }
  return toCsv(head, lines)
}

/** A cell of the first rows: a date shows its month as a word. */
export function previewCell(value: string, column: string | null, locale: string): string {
  if (column !== "dateOfBirth" && column !== "hireDate") return value
  try {
    return parseDateValue(value).date.toLocaleDateString(locale === "ar" ? "ar" : "en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" })
  } catch {
    return value
  }
}

export function ImportClient({ can }: { can: Record<ImportKind, boolean> }) {
  const t = useT()
  const im = t.import
  const { locale } = useLocale()
  const available = KINDS.filter((k) => can[k])
  const [kind, setKind] = useState<ImportKind>(available[0])
  const [source, setSource] = useState<Source>(EMPTY)
  const [fileName, setFileName] = useState("")
  const [trial, setTrial] = useState<TrialAnswer | null>(null)
  const [choices, setChoices] = useState<Choices>({})
  // An answer changes the counts: the trial runs again before the import.
  const [answered, setAnswered] = useState(false)
  const [busy, setBusy] = useState(false)
  const [onlyGood, setOnlyGood] = useState(false)
  const [past, setPast] = useState<PastJob[]>([])
  const [undo, setUndo] = useState<UndoPreview | null>(null)
  const [undoReason, setUndoReason] = useState("")

  const loadPast = useCallback(async () => {
    try {
      setPast((await apiRequest<{ items: PastJob[] }>(`/api/v1/import/${kind}`)).items ?? [])
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : im.pastFailed)
    }
  }, [kind, im.pastFailed])

  function start(next: Source, name = "") {
    setSource(next)
    setFileName(name)
    setTrial(null)
    setChoices({})
    setAnswered(false)
    setOnlyGood(false)
  }

  useEffect(() => {
    void loadPast()
  }, [loadPast])

  /** The server's refusal in the reader's language, where the screen knows it. */
  function problem(err: unknown): string {
    if (!(err instanceof ApiError)) return t.common.errorGeneric
    const reason = (err.details as { reason?: string } | undefined)?.reason
    const known: Record<string, string> = {
      TOO_BIG: im.tooBig, EMPTY_FILE: im.emptyFile, NOT_TEXT: im.xlsxMessage, NO_ACTIVE_YEAR: im.noActiveYear,
      CHANGED: im.changed, HAS_FAULTS: im.hasFaults, NOTHING_NEW: im.nothingNew, NOTHING_TO_TAKE_BACK: im.nothingToTakeBack, FORBIDDEN: im.notAllowed,
    }
    return known[reason ?? ""] ?? known[err.code] ?? err.message
  }

  async function onFile(f: File) {
    if (/\.(xlsx?|ods|pdf)$/i.test(f.name)) return void toast.error(im.xlsxMessage)
    if (f.size > 2 * 1024 * 1024) return void toast.error(im.tooBig)
    try {
      start({ bytes: new Uint8Array(await f.arrayBuffer()), text: "" }, f.name)
    } catch {
      toast.error(im.fileFailed)
    }
  }

  async function runTrial() {
    setBusy(true)
    try {
      setTrial(await apiRequest<TrialAnswer>(`/api/v1/import/${kind}`, { method: "POST", body: JSON.stringify(buildTrialBody(source, choices)) }))
      setAnswered(false)
      toast.success(im.trialDone)
    } catch (err) {
      toast.error(problem(err))
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    if (!trial) return
    setBusy(true)
    try {
      const done = await apiRequest<{ importNo: string; counts: Counts }>(`/api/v1/import/${kind}`, {
        method: "POST",
        body: JSON.stringify(buildImportBody(source, choices, trial.counts, onlyGood)),
      })
      toast.success(`${im.importDone}: ${done.importNo} (${im.newCount}: ${done.counts.new})`)
      start(EMPTY)
      void loadPast()
    } catch (err) {
      toast.error(problem(err))
      // The new result takes the old one's place, so staff can look again.
      const now = err instanceof ApiError ? (err.details as Partial<TrialAnswer> | undefined) : undefined
      if (now?.counts && now.rows) setTrial({ ...trial, ...now })
    } finally {
      setBusy(false)
    }
  }

  function answer(next: Choices) {
    setChoices(next)
    setAnswered(true)
  }

  function downloadFaults() {
    if (!trial) return
    const url = URL.createObjectURL(new Blob([faultsCsv(trial.rows, locale, [im.line, im.column, im.fault])], { type: "text/csv;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `import-faults-${kind}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function startUndo(job: PastJob) {
    setBusy(true)
    try {
      setUndo(await apiRequest<UndoPreview>("/api/v1/import/undo", { method: "POST", body: JSON.stringify({ jobId: job.id, mode: "preview" }) }))
      setUndoReason("")
    } catch (err) {
      toast.error(problem(err))
    } finally {
      setBusy(false)
    }
  }

  async function confirmUndo() {
    if (!undo) return
    if (undoReason.trim().length < 3) return void toast.error(im.undoNeedsReason)
    setBusy(true)
    try {
      const done = await apiRequest<{ importNo: string; go: number; stay: number }>("/api/v1/import/undo", { method: "POST", body: JSON.stringify(buildUndoBody(undo, undoReason)) })
      toast.success(`${im.undoDone}: ${done.importNo} (${im.undoGoes}: ${done.go}, ${im.undoStays}: ${done.stay})`)
      setUndo(null)
      void loadPast()
    } catch (err) {
      const now = err instanceof ApiError && err.code === "CHANGED" ? (err.details as UndoPreview | undefined) : undefined
      toast.error(now ? im.undoChanged : problem(err))
      if (now?.go) setUndo(now.status === "DONE" ? now : null)
    } finally {
      setBusy(false)
    }
  }

  const personName = (p: PersonInfo | { fullName: string; fullNameAr: string | null }) => (locale === "ar" && p.fullNameAr ? p.fullNameAr : p.fullName)
  const person = (p: PersonInfo) => [personName(p), p.number, locale === "ar" ? p.classNameAr : p.className].filter(Boolean).join(" · ")

  // One question for each guardian of the file, whatever number of rows.
  const guardianQuestions = new Map<string, { q: GuardianQuestion; lines: number[] }>()
  for (const r of trial?.rows ?? []) {
    for (const q of r.guardians ?? []) {
      const seen = guardianQuestions.get(q.key)
      if (seen) seen.lines.push(r.line)
      else guardianQuestions.set(q.key, { q, lines: [r.line] })
    }
  }
  const personRows = (trial?.rows ?? []).filter((r) => r.person)
  const faultRows = (trial?.rows ?? []).filter((r) => r.faults.length > 0)
  const differRows = (trial?.rows ?? []).filter((r) => r.status === "exists" && r.differs.length > 0)
  const remarkRows = (trial?.rows ?? []).filter((r) => r.faults.length === 0 && r.remarks.some((n) => n.code !== "WITHOUT_CLASS"))
  const mayImport = !!trial && !answered && trial.counts.new > 0 && (trial.counts.faults === 0 || onlyGood)
  const sureGuardians = [...guardianQuestions.values()].filter(({ q }) => q.matches.filter((m) => m.sameName).length === 1 && !choices.guardian?.[q.key])

  function countsText(raw: string): string {
    try {
      const c = JSON.parse(raw) as Partial<Counts>
      return [[im.newCount, c.new], [im.existsCount, c.exists], [im.faultsCount, c.faults], [im.undecidedCount, c.undecided]].filter(([, n]) => n).map(([k, n]) => `${k}: ${n}`).join(" · ")
    } catch {
      return ""
    }
  }

  const rowList = (rows: RowResult[], notes: (r: RowResult) => Note[], tone = "") => (
    <div className="max-h-64 space-y-1 overflow-y-auto">
      {rows.slice(0, SHOWN_ROWS).map((r) => (
        <div key={r.line} className={`rounded-md border p-2 text-xs ${tone}`}>
          <span className="font-medium">{im.line} {r.line}</span>
          {notes(r).map((n, i) => (
            <div key={i}>{noteText(n, locale)}</div>
          ))}
        </div>
      ))}
      {rows.length > SHOWN_ROWS && <p className="text-muted-foreground text-xs">{im.moreRows.replace("{n}", String(rows.length - SHOWN_ROWS))}</p>}
    </div>
  )

  const summary = (rows: UndoRow[]) => {
    const groups = new Map<string, UndoRow[]>()
    for (const r of rows) {
      const key = `${modelText(r.model, locale)}${r.code ? `: ${stayText(r, locale)}` : ""}`
      groups.set(key, [...(groups.get(key) ?? []), r])
    }
    return [...groups].map(([text, list]) => (
      <p key={text} className="text-xs">
        {text} ({list.length}) <bdi className="text-muted-foreground">{[...new Set(list.map((r) => r.label).filter(Boolean))].slice(0, 12).join(", ")}{list.length > 12 ? " …" : ""}</bdi>
      </p>
    ))
  }

  return (
    <div className="space-y-4">
      <PageHeader title={im.title} subtitle={im.subtitle} />
      <Tabs
        value={kind}
        onValueChange={(v) => {
          setKind(v as ImportKind)
          start(EMPTY)
        }}
      >
        <TabsList className="h-auto flex-wrap">
          {available.map((k) => (
            <TabsTrigger key={k} value={k}>
              {im.kind[k]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={kind} className="space-y-3">
          <Card data-testid={`import-${kind}`}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                {im.kind[kind]}
                <Button asChild variant="outline" size="sm">
                  <a href={`/templates/${kind}.csv`} download>
                    <Download className="size-3.5" /> {im.template}
                  </a>
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="import-file">{im.file}</Label>
                <Input
                  id="import-file"
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void onFile(f)
                    // The same file again after a correction fires this too.
                    e.target.value = ""
                  }}
                />
                {fileName && <p className="text-xs font-medium">{fileName}</p>}
                <p className="text-muted-foreground text-xs">{im.xlsxMessage}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="import-paste">
                  <ClipboardPaste className="inline size-3.5" /> {im.paste}
                </Label>
                <textarea
                  id="import-paste"
                  className="min-h-32 w-full rounded-md border bg-background p-2 text-sm"
                  value={source.text}
                  onChange={(e) => start({ bytes: null, text: e.target.value })}
                  placeholder={im.pasteHint}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={runTrial} disabled={busy || (!source.bytes && !source.text.trim())} variant={trial && !answered ? "outline" : "default"}>
                  <FileInput className="size-4" /> {answered ? im.trialAgain : im.trial}
                </Button>
                {trial && trial.counts.faults > 0 && (
                  <label className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={onlyGood} onChange={(e) => setOnlyGood(e.target.checked)} />
                    {im.onlyGood} ({trial.counts.faults} {im.stayOut})
                  </label>
                )}
                {trial && (
                  <Button onClick={runImport} disabled={busy || !mayImport}>
                    {im.importNow}: {trial.counts.new}
                  </Button>
                )}
                {(faultRows.length > 0 || differRows.length > 0) && (
                  <Button variant="ghost" size="sm" onClick={downloadFaults}>
                    {im.downloadFaults}
                  </Button>
                )}
              </div>
              {answered && <p className="text-warning-text text-sm">{im.answeredHint}</p>}

              {trial && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2 text-sm">
                    <Badge variant="success">{im.newCount}: {trial.counts.new}</Badge>
                    <Badge variant="secondary">{im.existsCount}: {trial.counts.exists}</Badge>
                    <Badge variant="destructive">{im.faultsCount}: {trial.counts.faults}</Badge>
                    {trial.counts.undecided > 0 && <Badge variant="warning">{im.undecidedCount}: {trial.counts.undecided}</Badge>}
                    {trial.withoutClass > 0 && <Badge variant="outline">{im.withoutClass}: {trial.withoutClass}</Badge>}
                    {trial.schoolYear && <Badge variant="outline">{im.schoolYear}: {locale === "ar" ? trial.schoolYear.nameAr : trial.schoolYear.name}</Badge>}
                  </div>
                  {trial.unknownColumns.length > 0 && (
                    <p className="text-warning-text text-sm">
                      {im.unknownColumns}: {trial.unknownColumns.join(", ")}
                    </p>
                  )}
                  {trial.seats.map((s) => (
                    <p key={s.name} className="text-danger-text text-sm">
                      {im.seatsMissing.replace("{class}", locale === "ar" ? s.nameAr : s.name).replace("{n}", String(s.missing))}
                    </p>
                  ))}

                  <div>
                    <p className="text-muted-foreground mb-1 text-xs font-medium">{im.firstRows}</p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b">
                            {trial.headers.map((h, i) => (
                              <th key={i} className={`p-1.5 text-start font-medium ${trial.columns[i] ? "" : "text-muted-foreground line-through"}`}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {trial.preview.map((row, i) => (
                            <tr key={i} className="border-b last:border-0">
                              {row.map((c, j) => (
                                <td key={j} className="p-1.5"><bdi>{previewCell(c, trial.columns[j] ?? null, locale)}</bdi></td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-muted-foreground mt-1 text-xs">{im.namesLookRight}</p>
                  </div>

                  {guardianQuestions.size > 0 && (
                    <div className="space-y-2" data-testid="guardian-questions">
                      <p className="text-sm font-medium">{im.guardianQuestion}</p>
                      <p className="text-muted-foreground text-xs">{im.guardianQuestionHint}</p>
                      {sureGuardians.length > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => answer({ ...choices, guardian: { ...choices.guardian, ...Object.fromEntries(sureGuardians.map(({ q }) => [q.key, `same:${q.matches.find((m) => m.sameName)!.id}`])) } })}
                        >
                          {im.sameForAll} ({sureGuardians.length})
                        </Button>
                      )}
                      <div className="max-h-96 space-y-2 overflow-y-auto">
                        {[...guardianQuestions.values()].map(({ q, lines }) => {
                          const picked = choices.guardian?.[q.key] ?? q.choice
                          const pick = (v: string) => answer({ ...choices, guardian: { ...choices.guardian, [q.key]: v } })
                          return (
                            <fieldset key={q.key} className="rounded-md border p-2 text-sm">
                              <legend className="px-1 text-xs">
                                <bdi>{q.name}</bdi> · <bdi dir="ltr">{q.phone}</bdi> · {im.line} {lines.slice(0, 8).join(", ")}
                              </legend>
                              {q.matches.map((m) => (
                                <label key={m.id} className="flex items-start gap-2 py-1">
                                  <input type="radio" className="mt-1" name={q.key} checked={picked === `same:${m.id}`} onChange={() => pick(`same:${m.id}`)} />
                                  <span>
                                    {im.samePerson}: <bdi>{personName(m)}</bdi> ({m.hasLogin ? im.hasLogin : im.noLogin})
                                    {m.blocked && <Badge variant="destructive" className="ms-1">{im.blockedSomewhere}</Badge>}
                                    <span className="text-muted-foreground block text-xs">{im.children}: {m.children.length > 0 ? m.children.map(person).join(locale === "ar" ? "، " : ", ") : "-"}</span>
                                  </span>
                                </label>
                              ))}
                              <label className="flex items-start gap-2 py-1">
                                <input type="radio" className="mt-1" name={q.key} checked={picked === "new"} onChange={() => pick("new")} />
                                <span>{im.somebodyElse}</span>
                              </label>
                            </fieldset>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {personRows.length > 0 && (
                    <div className="space-y-2" data-testid="person-questions">
                      <p className="text-sm font-medium">{im.personQuestion}</p>
                      <div className="max-h-96 space-y-2 overflow-y-auto">
                        {personRows.map((r) => {
                          const picked = choices.row?.[String(r.line)] ?? r.person!.choice
                          const pick = (v: string) => answer({ ...choices, row: { ...choices.row, [String(r.line)]: v } })
                          return (
                            <fieldset key={r.line} className="rounded-md border p-2 text-sm">
                              <legend className="px-1 text-xs">{im.line} {r.line}</legend>
                              <p className="text-xs">
                                {r.person!.line ? importText("MAYBE_SAME_LINE", { line: r.person!.line }, locale) : <>{importText("MAYBE_SAME", {}, locale)} <bdi>{r.person!.matches.map(person).join(", ")}</bdi></>}
                              </p>
                              <label className="me-4 inline-flex items-center gap-2 py-1">
                                <input type="radio" name={`row-${r.line}`} checked={picked === "skip"} onChange={() => pick("skip")} /> {im.skipRow}
                              </label>
                              <label className="inline-flex items-center gap-2 py-1">
                                <input type="radio" name={`row-${r.line}`} checked={picked === "new"} onChange={() => pick("new")} /> {im.newPerson}
                              </label>
                            </fieldset>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {faultRows.length > 0 && (
                    <div>
                      <p className="mb-1 text-sm font-medium">{im.faultsList}</p>
                      {rowList(faultRows, (r) => r.faults, "bg-destructive/5")}
                    </div>
                  )}
                  {differRows.length > 0 && (
                    <div>
                      <p className="mb-1 text-sm font-medium">{im.differsList}</p>
                      {rowList(differRows, (r) => r.differs)}
                    </div>
                  )}
                  {remarkRows.length > 0 && (
                    <div>
                      <p className="mb-1 text-sm font-medium">{im.remarksList}</p>
                      {rowList(remarkRows, (r) => r.remarks)}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{im.pastTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          {past.length === 0 ? (
            <p className="text-muted-foreground text-sm">{im.pastEmpty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b text-xs">
                    <th className="p-2 text-start font-medium">{im.importNo}</th>
                    <th className="p-2 text-start font-medium">{im.kindCol}</th>
                    <th className="p-2 text-start font-medium">{t.common.date}</th>
                    <th className="p-2 text-start font-medium">{t.common.status}</th>
                    <th className="p-2 text-start font-medium">{im.countsCol}</th>
                    <th className="p-2 text-start font-medium">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {past.map((j) => (
                    <tr key={j.id} className="border-b last:border-0">
                      <td className="p-2 font-mono text-xs"><bdi dir="ltr">{j.importNo}</bdi></td>
                      <td className="p-2">{im.kind[j.kind as ImportKind] ?? ""}</td>
                      <td className="p-2">{formatDateTime(j.createdAt, locale)}</td>
                      <td className="p-2">
                        <Badge variant={j.status === "DONE" ? "success" : "warning"}>{im.status[j.status as keyof typeof im.status] ?? ""}</Badge>
                        {j.reason && <span className="text-muted-foreground ms-2 text-xs">{j.reason}</span>}
                      </td>
                      <td className="p-2 text-xs">{countsText(j.counts)}</td>
                      <td className="p-2">
                        {j.status === "DONE" && can[j.kind as ImportKind] && (
                          <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={() => startUndo(j)}>
                            {im.takeBack}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* T5: taking back: what goes, what stays and why, and the reason. */}
      <Dialog open={!!undo} onOpenChange={(o) => !o && setUndo(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{im.takeBack}: {undo?.importNo}</DialogTitle>
          </DialogHeader>
          {undo && (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground text-xs">{im.undoHint}</p>
              <div>
                <p className="font-medium">{im.undoGoes}: {undo.go.length}</p>
                {summary(undo.go)}
              </div>
              <div>
                <p className="font-medium">{im.undoStays}: {undo.stay.length}</p>
                {summary(undo.stay)}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="undo-reason">{im.undoReason}</Label>
                <Input id="undo-reason" maxLength={500} value={undoReason} onChange={(e) => setUndoReason(e.target.value)} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setUndo(null)}>{t.common.cancel}</Button>
            <Button variant="destructive" disabled={busy || !undo?.go.length} onClick={confirmUndo}>{im.undoConfirm}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
