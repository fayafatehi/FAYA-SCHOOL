"use client"

import { useCallback, useEffect, useState } from "react"
import { HeartHandshake } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"
import { SAFETY } from "@/lib/site/content"

interface Options {
  selfStudentId: string | null
  children: { id: string; fullName: string }[]
  officerNamed: boolean
  workPhone: string | null
}

interface Mine {
  reports: { referenceNo: number; createdAt: string; state: string }[]
}

// K1: the concern report form. The text lives in component state only — it
// is never written to the device, because children share phones. If the send
// fails (no signal), everything the person typed stays on the screen.
export function ConcernForm() {
  const t = useT()
  const c = t.concerns
  const { locale } = useLocale()

  const [options, setOptions] = useState<Options | null>(null)
  const [mine, setMine] = useState<Mine | null>(null)
  const [category, setCategory] = useState<string>("")
  const [aboutKind, setAboutKind] = useState<"SELF" | "CHILD" | "OTHER" | "">("")
  const [studentId, setStudentId] = useState<string>("")
  const [aboutText, setAboutText] = useState<string>("")
  const [body, setBody] = useState("")
  const [aboutOfficer, setAboutOfficer] = useState<"OFFICER" | "BACKUP" | "">("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<{ referenceNo: number } | null>(null)
  // K3: the form can be opened with a reported message attached
  // (?message=<id>) — the id travels with the POST, and the officer sees that
  // one message's text and sender.
  const [messageId, setMessageId] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const m = params.get("message")
    if (m) setMessageId(m)
  }, [])

  const loadMine = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/concerns/mine")
      const json = await res.json()
      if (json?.ok) setMine(json.data as Mine)
    } catch {
      // "My reports" failing stays quiet — the form is the main path.
    }
  }, [])

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/v1/concerns/options")
        const json = await res.json()
        if (json?.ok) setOptions(json.data as Options)
      } catch {
        setError(c.requestError)
      }
    }
    void load()
    void loadMine()
  }, [c.requestError, loadMine])

  const stateLabel = (state: string) => (state === "CLOSED" ? c.stateClosed : state === "IN_REVIEW" ? c.stateInReview : c.stateReceived)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (body.trim().length < 10 || body.trim().length > 4000) {
      setError(c.bodyMin)
      return
    }
    setSending(true)
    try {
      const res = await fetch("/api/v1/concerns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          aboutKind,
          studentId: aboutKind === "CHILD" ? studentId : undefined,
          aboutText: aboutKind === "OTHER" ? aboutText : undefined,
          aboutOfficer: aboutOfficer || undefined,
          messageId: messageId ?? undefined,
          body: body.trim(),
        }),
      })
      const json = await res.json()
      if (!json?.ok) {
        const code = json?.error?.code
        if (code === "RATE_LIMITED") {
          const phone = json?.error?.details?.phone ?? options?.workPhone
          setError(`${c.rateLimited} ${phone ?? ""}`)
        } else if (code === "VALIDATION_ERROR") {
          setError(c.bodyMin)
        } else {
          setError(c.requestError)
        }
        return
      }
      setSent({ referenceNo: json.data.referenceNo })
      setBody("")
      setCategory("")
      setAboutKind("")
      setStudentId("")
      setAboutText("")
      setAboutOfficer("")
      void loadMine()
    } catch {
      // No signal or a crash: the text stays on the screen.
      setError(c.requestError)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-5">
      <Card data-testid="concern-form">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <HeartHandshake className="text-primary size-5" />
            {c.formTitle}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
            <p className="font-medium">{SAFETY.emergency[locale]}</p>
            {options?.workPhone && (
              <p className="text-muted-foreground mt-1 text-xs">
                {c.workPhoneLabel}: <span dir="ltr" className="text-foreground">{options.workPhone}</span>
              </p>
            )}
          </div>
          <p className="text-muted-foreground text-sm">{c.formHint}</p>
          {messageId && (
            <p className="rounded-lg border px-3 py-2 text-sm" data-testid="concern-attached-message">
              {c.attachedMessage}
            </p>
          )}

          {sent && (
            <div className="rounded-lg border bg-card px-4 py-3" data-testid="concern-sent">
              <p className="text-sm font-medium">{c.thankYou}</p>
              <p className="mt-1 text-sm">
                {c.yourNumber}: <span className="font-mono text-base font-bold" dir="ltr">#{sent.referenceNo}</span>
              </p>
              <p className="text-muted-foreground mt-1 text-xs">{c.whatNextBody}</p>
            </div>
          )}

          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-1.5">
              <Label>{c.categoryLabel}</Label>
              <Select value={category} onValueChange={setCategory} required>
                <SelectTrigger className="w-full" data-testid="concern-category">
                  <SelectValue placeholder={c.categoryLabel} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="HURT_OR_AFRAID">{c.catHurt}</SelectItem>
                  <SelectItem value="BULLYING">{c.catBullying}</SelectItem>
                  <SelectItem value="ONLINE">{c.catOnline}</SelectItem>
                  <SelectItem value="STAFF">{c.catStaff}</SelectItem>
                  <SelectItem value="HEALTH_HOME">{c.catHealthHome}</SelectItem>
                  <SelectItem value="OTHER">{c.catOther}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-1.5">
              <Label>{c.aboutLabel}</Label>
              <Select value={aboutKind} onValueChange={(v) => { setAboutKind(v as "SELF" | "CHILD" | "OTHER"); setStudentId(""); }} required>
                <SelectTrigger className="w-full" data-testid="concern-about">
                  <SelectValue placeholder={c.aboutLabel} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SELF">{c.aboutSelf}</SelectItem>
                  {(options?.children.length ?? 0) > 0 && <SelectItem value="CHILD">{options?.selfStudentId ? c.aboutChild : c.aboutStudent}</SelectItem>}
                  <SelectItem value="OTHER">{c.aboutOther}</SelectItem>
                </SelectContent>
              </Select>
              {aboutKind === "CHILD" && options && options.children.length > 0 && (
                <Select value={studentId} onValueChange={setStudentId} required>
                  <SelectTrigger className="w-full" data-testid="concern-child">
                    <SelectValue placeholder={c.aboutChoose} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.children.map((ch) => (
                      <SelectItem key={ch.id} value={ch.id}>{ch.fullName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {aboutKind === "OTHER" && (
                <Input
                  value={aboutText}
                  onChange={(e) => setAboutText(e.target.value)}
                  maxLength={200}
                  placeholder={c.aboutOtherPlaceholder}
                  data-testid="concern-about-text"
                />
              )}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="concern-body">{c.bodyLabel}</Label>
              <textarea
                id="concern-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={5}
                maxLength={4000}
                required
                className="border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring min-h-[110px] w-full rounded-md border px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2"
                data-testid="concern-body"
              />
              <p className="text-muted-foreground text-xs" dir="ltr">
                {body.trim().length}/4000 · {c.bodyMin}
              </p>
            </div>

            {options?.officerNamed && (
              <div className="grid gap-2 rounded-lg border px-3 py-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="aboutOfficer" checked={aboutOfficer === "OFFICER"} onChange={() => setAboutOfficer(aboutOfficer === "OFFICER" ? "" : "OFFICER")} data-testid="concern-officer-q" />
                  {c.officerQ}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="aboutOfficer" checked={aboutOfficer === "BACKUP"} onChange={() => setAboutOfficer(aboutOfficer === "BACKUP" ? "" : "BACKUP")} data-testid="concern-backup-q" />
                  {c.backupQ}
                </label>
              </div>
            )}

            {error && (
              <p className="text-destructive text-sm" data-testid="concern-error">
                {error}
              </p>
            )}

            <Button type="submit" disabled={sending} data-testid="concern-submit">
              {sending ? c.sending : c.submit}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card data-testid="concern-mine">
        <CardHeader>
          <CardTitle className="text-base">{c.myReports}</CardTitle>
        </CardHeader>
        <CardContent>
          {mine && mine.reports.length === 0 && <p className="text-muted-foreground text-sm">{c.noReports}</p>}
          {mine && mine.reports.length > 0 && (
            <div className="space-y-2">
              {mine.reports.map((r) => (
                <div key={r.referenceNo} className="flex items-center justify-between border-b pb-2 text-sm last:border-0 last:pb-0">
                  <span className="font-mono" dir="ltr">#{r.referenceNo}</span>
                  <span className="text-muted-foreground" dir="ltr">{new Date(r.createdAt).toLocaleDateString()}</span>
                  <Badge variant={r.state === "CLOSED" ? "secondary" : r.state === "IN_REVIEW" ? "warning" : "default"}>{stateLabel(r.state)}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
