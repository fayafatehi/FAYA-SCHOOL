"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useLocale, useT } from "@/components/app/locale-provider"

interface InboxRow {
  id: string
  referenceNo: number
  createdAt: string
  category: string
  state: string
  opened: boolean
  aboutOfficer: string | null
  /** How long it has waited, computed once when the list is loaded — the
   *  render itself stays pure. */
  waiting: string
}

interface Detail {
  id: string
  referenceNo: number
  createdAt: string
  category: string
  state: string
  aboutKind: string
  aboutText: string | null
  aboutOfficer: string | null
  student: { fullName: string; fullNameAr: string | null; studentNo: string; className: string | null; classNameAr: string | null } | null
  reporter: { fullName: string; fullNameAr: string | null } | null
  reporterRole: string
  body: string
  closeReason: string | null
  closedAt: string | null
  firstOpenedAt: string | null
  notes: { id: string; authorName: string; body: string; createdAt: string }[]
}

// K1: the officer's inbox. The list shows number, date, kind, state and how
// long a report has waited — never the text. Opening one shows the text and
// records who opened it and when. Notes are append-only; nothing in the app
// deletes a concern.
export function ConcernsClient() {
  const t = useT()
  const c = t.concerns
  const { locale } = useLocale()
  const named = (en: string, ar: string | null) => (locale === "ar" && ar ? ar : en)
  const [rows, setRows] = useState<InboxRow[] | null>(null)
  const [selected, setSelected] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState("")
  const [closeReason, setCloseReason] = useState("")
  const [busy, setBusy] = useState(false)

  const loadInbox = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/concerns")
      const json = await res.json()
      if (!json?.ok) throw new Error()
      const now = Date.now()
      const reports = (json.data.reports as Omit<InboxRow, "waiting">[]).map((r) => {
        const hours = Math.max(0, Math.floor((now - new Date(r.createdAt).getTime()) / 3_600_000))
        return { ...r, waiting: hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d` }
      })
      setRows(reports)
      setError(null)
    } catch {
      setError(c.requestError)
    }
  }, [c.requestError])

  useEffect(() => {
    void loadInbox()
  }, [loadInbox])

  const openReport = async (id: string) => {
    setBusy(true)
    try {
      const res = await fetch(`/api/v1/concerns/${id}`)
      const json = await res.json()
      if (!json?.ok) throw new Error()
      setSelected(json.data as Detail)
      setNote("")
      setCloseReason("")
      void loadInbox()
    } catch {
      toast.error(c.openError)
    } finally {
      setBusy(false)
    }
  }

  const addNote = async () => {
    if (!selected || note.trim().length === 0) return
    setBusy(true)
    try {
      const res = await fetch(`/api/v1/concerns/${selected.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: note.trim() }),
      })
      const json = await res.json()
      if (!json?.ok) throw new Error()
      toast.success(c.noteAdded)
      await openReport(selected.id)
    } catch {
      toast.error(c.openError)
    } finally {
      setBusy(false)
    }
  }

  const changeState = async (state: string) => {
    if (!selected) return
    if (state === "CLOSED" && closeReason.trim().length < 10) {
      toast.error(c.closeReasonMin)
      return
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/v1/concerns/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state, closeReason: state === "CLOSED" ? closeReason.trim() : undefined }),
      })
      const json = await res.json()
      if (!json?.ok) throw new Error(json?.error?.message)
      toast.success(c.stateChanged)
      await openReport(selected.id)
    } catch {
      toast.error(c.openError)
    } finally {
      setBusy(false)
    }
  }

  const stateLabel = (state: string) => (state === "CLOSED" ? c.stateClosed : state === "IN_REVIEW" ? c.stateInReview : c.stateReceived)
  const roleLabel = (role: string) => (role === "STUDENT" ? c.byStudent : role === "PARENT" ? c.byParent : c.byStaff)
  const kindLabel = (category: string) =>
    category === "HURT_OR_AFRAID" ? c.catHurt : category === "BULLYING" ? c.catBullying : category === "ONLINE" ? c.catOnline : category === "STAFF" ? c.catStaff : category === "HEALTH_HOME" ? c.catHealthHome : c.catOther

  return (
    <div>
      <PageHeader title={c.inboxTitle} subtitle={c.inboxHint} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2" data-testid="concern-inbox">
          <CardContent className="p-2">
            {error && <p className="text-destructive p-3 text-sm">{error}</p>}
            {rows && rows.length === 0 && <p className="text-muted-foreground p-3 text-sm">{c.empty}</p>}
            <div className="space-y-1">
              {rows?.map((r) => (
                <button
                  key={r.id}
                  onClick={() => void openReport(r.id)}
                  className={`w-full rounded-md px-3 py-2 text-start text-sm hover:bg-accent ${selected?.id === r.id ? "bg-accent" : ""}`}
                  data-testid="concern-row"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium" dir="ltr">#{r.referenceNo}</span>
                    {r.opened ? (
                      <Badge variant="secondary">{c.opened}</Badge>
                    ) : (
                      <Badge data-testid="concern-unopened">{c.unopened}</Badge>
                    )}
                  </div>
                  <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span>{kindLabel(r.category)}</span>
                    <span dir="ltr">{new Date(r.createdAt).toLocaleDateString()}</span>
                    <span>{stateLabel(r.state)}</span>
                    <span dir="ltr">{c.colWaiting}: {r.waiting}</span>
                    {r.aboutOfficer && <Badge variant="warning">{c.aboutNamed}</Badge>}
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3" data-testid="concern-detail">
          <CardHeader>
            <CardTitle className="text-base">{selected ? `#${selected.referenceNo}` : c.inboxTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!selected && <p className="text-muted-foreground text-sm">{rows && rows.length > 0 ? c.pickHint : c.empty}</p>}
            {selected && (
              <>
                <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  <span>{kindLabel(selected.category)}</span>
                  <span dir="ltr">{new Date(selected.createdAt).toLocaleString()}</span>
                  <span>{stateLabel(selected.state)}</span>
                  {selected.aboutOfficer && <Badge variant="warning">{c.aboutNamed}</Badge>}
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">{c.detailAbout}</dt>
                  <dd className="font-medium" data-testid="concern-detail-about">
                    {selected.student ? (
                      <>
                        <bdi>{named(selected.student.fullName, selected.student.fullNameAr)}</bdi>
                        {selected.student.className && <> · <bdi>{named(selected.student.className, selected.student.classNameAr)}</bdi></>}
                        {" · "}<bdi dir="ltr">{selected.student.studentNo}</bdi>
                      </>
                    ) : selected.aboutText ? (
                      <bdi>{selected.aboutText}</bdi>
                    ) : selected.aboutKind === "SELF" && selected.reporterRole !== "STUDENT" ? (
                      c.detailSelf
                    ) : (
                      c.detailGone
                    )}
                  </dd>
                  <dt className="text-muted-foreground">{c.detailReporter}</dt>
                  <dd className="font-medium" data-testid="concern-detail-reporter">
                    <bdi>{selected.reporter ? named(selected.reporter.fullName, selected.reporter.fullNameAr) : c.detailGone}</bdi> · {roleLabel(selected.reporterRole)}
                  </dd>
                </dl>
                <p dir="auto" className="rounded-lg border bg-background px-3 py-2 text-sm whitespace-pre-wrap" data-testid="concern-body">
                  {selected.body}
                </p>

                <div className="space-y-2">
                  <p className="text-sm font-medium">{t.concerns.stateLabel}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={selected.state} onValueChange={(v) => void changeState(v)}>
                      <SelectTrigger className="w-44" data-testid="concern-state">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="RECEIVED">{c.stateReceived}</SelectItem>
                        <SelectItem value="IN_REVIEW">{c.stateInReview}</SelectItem>
                        <SelectItem value="CLOSED">{c.stateClosed}</SelectItem>
                      </SelectContent>
                    </Select>
                    {selected.state === "CLOSED" && <span className="text-muted-foreground text-xs">{selected.closedAt ? new Date(selected.closedAt).toLocaleDateString() : ""}</span>}
                  </div>
                  <div className="grid gap-1.5">
                    <p className="text-sm font-medium">{c.closeReasonLabel}</p>
                    <textarea
                      value={closeReason}
                      onChange={(e) => setCloseReason(e.target.value)}
                      rows={2}
                      maxLength={2000}
                      className="border-input bg-background min-h-[44px] w-full rounded-md border px-3 py-2 text-sm"
                      data-testid="concern-close-reason"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t pt-3">
                  <p className="text-sm font-medium">{c.addNote}</p>
                  {selected.notes.length > 0 && (
                    <div className="space-y-1.5" data-testid="concern-notes">
                      {selected.notes.map((n) => (
                        <div key={n.id} className="rounded border px-3 py-2 text-sm">
                          <p className="text-muted-foreground text-xs">
                            {n.authorName} · <span dir="ltr">{new Date(n.createdAt).toLocaleString()}</span>
                          </p>
                          <p dir="auto" className="mt-1 whitespace-pre-wrap">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder={c.notePlaceholder}
                    className="border-input bg-background min-h-[44px] w-full rounded-md border px-3 py-2 text-sm"
                    data-testid="concern-note-input"
                  />
                  <Button size="sm" variant="outline" onClick={() => void addNote()} disabled={busy || note.trim().length === 0} data-testid="concern-note-add">
                    {c.addNote}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
