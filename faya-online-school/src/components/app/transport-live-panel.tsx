"use client"

import { useEffect, useState, useCallback } from "react"
import { useT } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { RefreshCw } from "lucide-react"

export interface LiveVehicle {
  vehicleId: string
  plateNo: string
  model: string | null
  driverName: string | null
  routes: string[]
  stops?: string[]
  freshness: "LIVE" | "STALE" | "OFFLINE" | null
  lat: number | null
  lng: number | null
  speedKmh: number | null
  headingDeg: number | null
  recordedAt: string | null
  // K5: family answers only — a trip flag, the nearest stop name (when the
  // stops carry positions) and the "not on a trip now" note.
  trip?: string | null
  onTrip?: boolean
  tripNote?: string | null
  nearestStop?: string | null
}

const FRESHNESS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "warning" | "outline"> = {
  LIVE: "default",
  STALE: "warning",
  OFFLINE: "secondary",
}

/**
 * FUT-10 batch 1: live bus positions from the GPS devices. Polls
 * GET /api/v1/transport/live every 30 s (the endpoint is role-scoped: the
 * fleet for staff, the family's own buses for parents and students) —
 * positions come only from real device pings, staleness is the documented
 * ladder, and nothing is drawn on a map.
 */
export function LivePositionsList({ payload }: { payload: { vehicles: LiveVehicle[]; generatedAt: string } }) {
  const t = useT()
  const tl = t.transportLive

  if (payload.vehicles.length === 0) {
    return <p className="text-muted-foreground text-sm">{tl.empty}</p>
  }

  return (
    <div className="space-y-3" data-testid="transport-live-list">
      {payload.vehicles.map((v) => (
        <div key={v.vehicleId} className="border-b pb-3 last:border-0 last:pb-0" data-testid="transport-live-vehicle">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-sm font-medium">
              <span dir="ltr">{v.plateNo}</span>
              {v.routes.length > 0 && <span className="text-muted-foreground font-normal"> · {v.routes.join(", ")}</span>}
            </div>
            {v.freshness ? (
              <Badge variant={FRESHNESS_VARIANT[v.freshness]} data-testid={`transport-live-${v.freshness.toLowerCase()}`}>
                {tl[v.freshness.toLowerCase() as "live" | "stale" | "offline"]}
              </Badge>
            ) : (
              <Badge variant="secondary">{tl.offline}</Badge>
            )}
          </div>
          <div className="text-muted-foreground mt-1 text-xs">
            {v.driverName && <span>{v.driverName}</span>}
            {v.stops && v.stops.length > 0 && <span>{v.driverName ? " · " : ""}{tl.stops}: {v.stops.join(", ")}</span>}
          </div>
          {v.onTrip === false ? (
            <p className="text-muted-foreground mt-1 text-xs" data-testid="transport-not-on-trip">
              {v.tripNote ?? tl.notOnTrip}
            </p>
          ) : v.nearestStop ? (
            <div className="mt-1 text-xs">
              <span className="text-foreground font-medium">{v.nearestStop}</span>
              {v.speedKmh !== null && (
                <span className="text-muted-foreground" dir="ltr">
                  {" · "}{v.speedKmh.toFixed(0)} km/h
                </span>
              )}
              <span className="text-muted-foreground">
                {" · "}{tl.lastSeen}: {new Date(v.recordedAt!).toLocaleTimeString()}
              </span>
            </div>
          ) : v.recordedAt ? (
            <div className="mt-1 text-xs">
              <span dir="ltr" className="font-mono">
                {v.lat?.toFixed(5)}, {v.lng?.toFixed(5)}
              </span>
              {v.speedKmh !== null && (
                <span className="text-muted-foreground" dir="ltr">
                  {" · "}{v.speedKmh.toFixed(0)} km/h
                </span>
              )}
              <span className="text-muted-foreground">
                {" · "}{tl.lastSeen}: {new Date(v.recordedAt).toLocaleTimeString()}
              </span>
            </div>
          ) : (
            <p className="text-muted-foreground mt-1 text-xs">{tl.noPings}</p>
          )}
        </div>
      ))}
    </div>
  )
}

/** The admin fleet panel: same list, with polling and a manual refresh. */
export function TransportLivePanel() {
  const t = useT()
  const tl = t.transportLive
  const [payload, setPayload] = useState<{ vehicles: LiveVehicle[]; generatedAt: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ vehicles: LiveVehicle[]; generatedAt: string }>("/api/v1/transport/live")
      setPayload(res)
      setError(null)
    } catch {
      setError(tl.requestError)
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 30_000)
    return () => clearInterval(timer)
  }, [load])

  return (
    <Card data-testid="transport-live-panel">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{tl.title}</CardTitle>
        <Button size="sm" variant="outline" onClick={() => void load()} data-testid="transport-live-refresh">
          <RefreshCw className="size-4" />
          {tl.refresh}
        </Button>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground mb-3 text-xs">{tl.subtitle}</p>
        {loading && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
        {error && <p className="text-destructive text-sm">{error}</p>}
        {payload && <LivePositionsList payload={payload} />}
      </CardContent>
    </Card>
  )
}
