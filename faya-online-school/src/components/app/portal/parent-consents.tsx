"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useT, useLocale } from "@/components/app/locale-provider"

interface ConsentKindView {
  key: string
  titleEn: string
  titleAr: string
  subject: "CHILD" | "GUARDIAN"
  version: number
  textEn: string
  textAr: string
  perChild?: { studentId: string; childName: string; value: "YES" | "NO" | null }[]
  value?: "YES" | "NO" | null
}

interface ConsentsPayload {
  guardian: boolean
  waiting: number
  kinds: ConsentKindView[]
}

/**
 * K2: the parent's "Permissions" page — the school asks, the parent answers,
 * and can change their mind. One immutable row per answer; the newest one
 * counts. Not answered counts as no, and nothing is taken away for a no.
 */
export function ParentConsents() {
  const t = useT()
  const c = t.consents
  const { locale } = useLocale()
  const [data, setData] = useState<ConsentsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/consents")
      const json = await res.json()
      if (!json?.ok) throw new Error()
      setData(json.data as ConsentsPayload)
      setError(null)
    } catch {
      setError(c.requestError)
    }
  }, [c.requestError])

  useEffect(() => {
    void load()
  }, [load])

  const answer = async (kind: string, studentId: string | undefined, value: "YES" | "NO") => {
    setBusy(`${kind}:${studentId ?? "self"}`)
    try {
      const res = await fetch("/api/v1/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, value, ...(studentId ? { studentId } : {}) }),
      })
      const json = await res.json()
      if (!json?.ok) throw new Error()
      toast.success(c.saved)
      await load()
    } catch {
      toast.error(c.requestError)
    } finally {
      setBusy(null)
    }
  }

  const valueBadge = (value: "YES" | "NO" | null) =>
    value === "YES" ? <Badge variant="success">{c.yes}</Badge> : value === "NO" ? <Badge variant="secondary">{c.no}</Badge> : <Badge variant="warning">{c.notAnswered}</Badge>

  return (
    <div className="space-y-4" data-testid="parent-consents">
      <div>
        <h2 className="font-display text-xl font-bold">{c.title}</h2>
        <p className="text-muted-foreground mt-1 text-sm">{c.subtitle}</p>
      </div>
      {error && <p className="text-destructive text-sm">{error}</p>}
      {!data && !error && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
      {data &&
        data.kinds.map((kind) => (
          <Card key={kind.key} data-testid={`consent-${kind.key}`}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{locale === "ar" ? kind.titleAr : kind.titleEn}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-muted-foreground text-xs" dir="auto">
                {locale === "ar" ? kind.textAr : kind.textEn}
              </p>
              <p className="text-muted-foreground text-xs">{c.versionNote.replace("{v}", String(kind.version))}</p>
              {kind.subject === "CHILD"
                ? kind.perChild?.map((ch) => (
                    <div key={ch.studentId} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                      <span className="text-sm">{c.childFor.replace("{name}", ch.childName)}</span>
                      <div className="flex items-center gap-1.5">
                        {valueBadge(ch.value)}
                        <Button size="sm" variant={ch.value === "YES" ? "default" : "outline"} disabled={busy === `${kind.key}:${ch.studentId}`} onClick={() => void answer(kind.key, ch.studentId, "YES")} data-testid={`consent-yes-${kind.key}`}>
                          {c.yes}
                        </Button>
                        <Button size="sm" variant={ch.value === "NO" ? "secondary" : "outline"} disabled={busy === `${kind.key}:${ch.studentId}`} onClick={() => void answer(kind.key, ch.studentId, "NO")} data-testid={`consent-no-${kind.key}`}>
                          {c.no}
                        </Button>
                      </div>
                    </div>
                  ))
                : (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                      <span className="text-sm">{c.yourself}</span>
                      <div className="flex items-center gap-1.5">
                        {valueBadge(kind.value ?? null)}
                        <Button size="sm" variant={kind.value === "YES" ? "default" : "outline"} disabled={busy === `${kind.key}:self`} onClick={() => void answer(kind.key, undefined, "YES")} data-testid={`consent-yes-${kind.key}`}>
                          {c.yes}
                        </Button>
                        <Button size="sm" variant={kind.value === "NO" ? "secondary" : "outline"} disabled={busy === `${kind.key}:self`} onClick={() => void answer(kind.key, undefined, "NO")} data-testid={`consent-no-${kind.key}`}>
                          {c.no}
                        </Button>
                      </div>
                    </div>
                  )}
            </CardContent>
          </Card>
        ))}
    </div>
  )
}

/** The start-page badge: N questions are waiting (never blocking). */
export function ConsentsWaitingBadge() {
  const t = useT()
  const c = t.consents
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/v1/consents")
        const json = await res.json()
        if (json?.ok && json.data?.guardian) setWaiting(json.data.waiting as number)
      } catch {
        // quiet — the badge is optional
      }
    }
    void load()
  }, [])
  if (waiting <= 0) return null
  return (
    <div className="rounded-lg border border-warning/50 bg-warning-soft px-3 py-2 text-sm" data-testid="consents-waiting">
      {c.waiting.replace("{n}", String(waiting))}
    </div>
  )
}
