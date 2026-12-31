"use client"

import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT } from "@/components/app/locale-provider"

interface ReviewedMessage {
  id: string
  subject: string
  body: string
  createdAt: string
  readAt: string | null
  sender: { id: string; name: string }
  recipient: { id: string; name: string }
}

interface Look {
  id: string
  reviewerName: string
  targetKind: string
  targetId: string
  periodFrom: string
  periodTo: string
  reason: string
  createdAt: string
}

interface Target {
  id: string
  name: string
  roles: string
}

/**
 * K3: the review screen. Choose a person or a class and a period, write a
 * reason (at least 10 characters) — only then the server returns the
 * conversations. Every look is stored and visible to both roles; read only:
 * no edit, no delete, no answering, and looking never marks a message as
 * read. A reviewer cannot review their own conversations here.
 */
export function MessagesReviewClient() {
  const t = useT()
  const m = t.messageReview
  const [targets, setTargets] = useState<Target[]>([])
  const [search, setSearch] = useState("")
  const [targetKind, setTargetKind] = useState<"PERSON" | "CLASS">("PERSON")
  const [targetId, setTargetId] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [reason, setReason] = useState("")
  const [conversations, setConversations] = useState<ReviewedMessage[] | null>(null)
  const [looks, setLooks] = useState<Look[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const loadLooks = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/messages/review")
      const json = await res.json()
      if (json?.ok) setLooks(json.data.looks as Look[])
    } catch {
      // the looks list is secondary
    }
  }, [])

  useEffect(() => {
    void loadLooks()
  }, [loadLooks])

  // Person search: the server answers with id, name and roles only.
  useEffect(() => {
    if (targetKind !== "PERSON" || search.trim().length < 2) {
      setTargets([])
      return
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/messages/review/targets?search=${encodeURIComponent(search.trim())}`)
        const json = await res.json()
        if (json?.ok) setTargets(json.data.targets as Target[])
      } catch {
        setTargets([])
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [search, targetKind])

  const run = async () => {
    setError(null)
    if (reason.trim().length < 10) {
      setError(m.reasonMin)
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/api/v1/messages/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetKind,
          targetId,
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
          reason: reason.trim(),
        }),
      })
      const json = await res.json()
      if (!json?.ok) {
        setError(json?.error?.message ?? m.requestError)
        return
      }
      setConversations(json.data.conversations as ReviewedMessage[])
      setReason("")
      void loadLooks()
    } catch {
      setError(m.requestError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader title={m.title} subtitle={m.subtitle} />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">{m.formTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-1.5">
              <Label>{m.targetKind}</Label>
              <Select value={targetKind} onValueChange={(v) => { setTargetKind(v as "PERSON" | "CLASS"); setTargetId(""); }}>
                <SelectTrigger className="w-full" data-testid="review-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PERSON">{m.person}</SelectItem>
                  <SelectItem value="CLASS">{m.class}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {targetKind === "PERSON" ? (
              <div className="grid gap-1.5">
                <Label htmlFor="review-search">{m.person}</Label>
                <Input id="review-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={m.searchPlaceholder} data-testid="review-search" />
                <Select value={targetId} onValueChange={setTargetId}>
                  <SelectTrigger className="w-full" data-testid="review-target">
                    <SelectValue placeholder={m.pickPerson} />
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name} ({t.roles})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="grid gap-1.5">
                <Label htmlFor="review-class">{m.class}</Label>
                <ReviewClassSelect value={targetId} onChange={setTargetId} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="review-from">{m.from}</Label>
                <Input id="review-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="review-from" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="review-to">{m.to}</Label>
                <Input id="review-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} data-testid="review-to" />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="review-reason">{m.reason}</Label>
              <textarea
                id="review-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder={m.reasonPlaceholder}
                className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                data-testid="review-reason"
              />
            </div>
            {error && <p className="text-destructive text-sm" data-testid="review-error">{error}</p>}
            <Button onClick={() => void run()} disabled={busy || !targetId || !from || !to} data-testid="review-run">
              {m.open}
            </Button>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">{m.conversations}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!conversations && <p className="text-muted-foreground text-sm">{m.pickFirst}</p>}
            {conversations?.length === 0 && <p className="text-muted-foreground text-sm">{m.none}</p>}
            {conversations?.map((msg) => (
              <div key={msg.id} className="rounded-lg border px-3 py-2" data-testid="reviewed-message">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">{msg.subject}</span>
                  <Badge variant="secondary">{m.readOnly}</Badge>
                </div>
                <p className="text-muted-foreground mt-1 text-xs">
                  {msg.sender.name} → {msg.recipient.name} · <span dir="ltr">{new Date(msg.createdAt).toLocaleString()}</span>
                </p>
                <p dir="auto" className="mt-1 text-sm whitespace-pre-wrap">{msg.body}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4" data-testid="review-looks">
        <CardHeader>
          <CardTitle className="text-base">{m.looks}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {looks && looks.length === 0 && <p className="text-muted-foreground text-sm">{m.noLooks}</p>}
          {looks?.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm last:border-0 last:pb-0">
              <span className="font-medium">{l.reviewerName}</span>
              <span className="text-muted-foreground text-xs" dir="ltr">
                {l.targetKind === "PERSON" ? m.person : m.class} · {l.periodFrom.slice(0, 10)} → {l.periodTo.slice(0, 10)}
              </span>
              <span className="text-muted-foreground min-w-0 text-xs" dir="auto">{l.reason}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

/** The class picker loads its options itself. */
function ReviewClassSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT()
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/v1/classes")
        const json = await res.json()
        if (json?.ok && Array.isArray(json.data)) setClasses(json.data as { id: string; name: string }[])
      } catch {
        setClasses([])
      }
    }
    void load()
  }, [])
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full" data-testid="review-class">
        <SelectValue placeholder={t.consents.allClasses} />
      </SelectTrigger>
      <SelectContent>
        {classes.map((cl) => (
          <SelectItem key={cl.id} value={cl.id}>{cl.name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
