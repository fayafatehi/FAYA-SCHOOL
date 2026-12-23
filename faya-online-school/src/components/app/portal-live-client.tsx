"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

interface SessionItem {
  id: string
  title: string
  titleAr: string | null
  provider: string
  joinUrl: string
  scheduledAt: string
  durationMin: number
  status: string
  course: { id: string; title: string; titleAr: string | null }
}

function statusVariant(status: string): "success" | "info" | "secondary" | "destructive" {
  if (status === "LIVE") return "success"
  if (status === "SCHEDULED") return "info"
  if (status === "ENDED") return "secondary"
  return "destructive"
}

/** Phase 8 portal: upcoming/past live sessions + private calendar subscription feed. */
export function PortalLiveClient() {
  const t = useT()
  const ls = t.liveSessions
  const { locale } = useLocale()

  const [upcoming, setUpcoming] = useState<SessionItem[]>([])
  const [past, setPast] = useState<SessionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedPath, setFeedPath] = useState<string | null>(null)
  const [rotating, setRotating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [up, all] = await Promise.all([
        apiRequest<{ items: SessionItem[] }>("/api/v1/sessions?upcoming=1&pageSize=10"),
        apiRequest<{ items: SessionItem[] }>("/api/v1/sessions?pageSize=50"),
      ])
      setUpcoming(up.items)
      // GET returns newest-first; keep only finished/cancelled ones for "past".
      setPast(all.items.filter((s) => s.status === "ENDED" || s.status === "CANCELLED").slice(0, 5))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadToken = useCallback(async () => {
    try {
      const data = await apiRequest<{ hasToken: boolean; feedPath: string | null }>("/api/v1/calendar/token")
      setFeedPath(data.feedPath)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
    void loadToken()
  }, [load, loadToken])

  const sessionTitle = (s: SessionItem) => (locale === "ar" && s.titleAr ? s.titleAr : s.title)
  const courseTitle = (s: SessionItem) => (locale === "ar" && s.course.titleAr ? s.course.titleAr : s.course.title)

  const join = (s: SessionItem) => {
    window.open(s.joinUrl, "_blank", "noopener,noreferrer")
  }

  const rotateToken = async () => {
    setRotating(true)
    try {
      const data = await apiRequest<{ feedPath: string }>("/api/v1/calendar/token", { method: "POST" })
      setFeedPath(data.feedPath)
      toast.success(ls.tokenRotated)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRotating(false)
    }
  }

  const copyFeedUrl = async () => {
    if (!feedPath) return
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${feedPath}`)
      toast.success(ls.copied)
    } catch {
      toast.error(t.common.errorGeneric)
    }
  }

  const statusLabel = (status: string) => {
    if (status === "LIVE") return ls.statusLive
    if (status === "ENDED") return ls.statusEnded
    if (status === "CANCELLED") return ls.statusCancelled
    return ls.statusScheduled
  }

  return (
    <div className="space-y-6" data-testid="portal-live">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{ls.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{ls.description}</p>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">{ls.upNext}</h2>
        {loading ? (
          <p className="text-muted-foreground text-sm">{t.common.loading}</p>
        ) : upcoming.length === 0 ? (
          <p className="text-muted-foreground text-sm">{ls.noSessions}</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {upcoming.map((s) => (
              <Card key={s.id}>
                <CardContent className="space-y-2 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold">{sessionTitle(s)}</h3>
                      <p className="text-muted-foreground text-xs">{courseTitle(s)}</p>
                    </div>
                    <Badge variant={statusVariant(s.status)}>{statusLabel(s.status)}</Badge>
                  </div>
                  <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="secondary">{s.provider}</Badge>
                    <span dir="ltr">{formatDateTime(s.scheduledAt, locale)}</span>
                    <span dir="ltr">{s.durationMin}′</span>
                  </p>
                  <div className="flex justify-end">
                    <Button size="sm" onClick={() => join(s)}>{ls.join}</Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">{ls.past}</h2>
        {!loading && past.length === 0 ? (
          <p className="text-muted-foreground text-sm">{ls.noSessions}</p>
        ) : (
          <div className="space-y-2">
            {past.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{sessionTitle(s)}</p>
                  <p className="text-muted-foreground text-xs">
                    {courseTitle(s)} · <span dir="ltr">{formatDateTime(s.scheduledAt, locale)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{s.provider}</Badge>
                  <Badge variant={statusVariant(s.status)}>{statusLabel(s.status)}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Card>
        <CardContent className="space-y-3 px-4 py-4">
          <h2 className="text-sm font-semibold">{ls.calendarFeed}</h2>
          <p className="text-muted-foreground text-xs">{ls.calendarFeedHint}</p>
          {feedPath ? (
            <div className="flex flex-wrap gap-2">
              <Input readOnly dir="ltr" value={feedPath} className="min-w-0 flex-1 font-mono text-xs" />
              <Button variant="outline" onClick={copyFeedUrl}>{ls.copyFeedUrl}</Button>
              <Button variant="outline" onClick={rotateToken} disabled={rotating}>{ls.rotateToken}</Button>
            </div>
          ) : (
            <div>
              <Button onClick={rotateToken} disabled={rotating}>{ls.rotateToken}</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
