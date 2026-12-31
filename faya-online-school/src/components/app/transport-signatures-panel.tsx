"use client"

import { useEffect, useState, useCallback } from "react"
import { useT } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { RefreshCw } from "lucide-react"

export interface HandoverSignature {
  id: string
  studentName: string
  direction: "PICKUP" | "DROPOFF"
  stopName: string | null
  signedByName: string
  signatureData: string
  capturedAt: string
  routeName: string
  plateNo: string
}

/**
 * FUT-10 batch 2: the signed handover records. The image comes back exactly
 * as the guardian drew it — the server never redraws a signature.
 */
export function HandoverSignaturesList({ handovers }: { handovers: HandoverSignature[] }) {
  const t = useT()
  const ts = t.transportSignatures

  if (handovers.length === 0) {
    return <p className="text-muted-foreground text-sm">{ts.empty}</p>
  }

  return (
    <div className="space-y-3" data-testid="handover-list">
      {handovers.map((h) => (
        <div key={h.id} className="border-b pb-3 last:border-0 last:pb-0" data-testid="handover-item">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-sm font-medium">
              {h.studentName}
              <span className="text-muted-foreground font-normal"> · {h.routeName}</span>
            </div>
            <Badge variant={h.direction === "PICKUP" ? "default" : "secondary"} data-testid={`handover-${h.direction.toLowerCase()}`}>
              {h.direction === "PICKUP" ? ts.pickup : ts.dropoff}
            </Badge>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
              {ts.signedBy}: <span className="text-foreground">{h.signedByName}</span>
            </span>
            {h.stopName && <span>{h.stopName}</span>}
            <span dir="ltr">{h.plateNo}</span>
            <span dir="ltr">{new Date(h.capturedAt).toLocaleString()}</span>
          </div>
          <img
            src={h.signatureData}
            alt={ts.signatureAlt}
            className="mt-1 h-12 w-auto max-w-[220px] rounded border bg-white"
            data-testid="handover-signature-img"
          />
        </div>
      ))}
    </div>
  )
}

/** The admin panel: newest handover signatures, polling like the fleet list. */
export function TransportSignaturesPanel() {
  const t = useT()
  const ts = t.transportSignatures
  const [handovers, setHandovers] = useState<HandoverSignature[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ handovers: HandoverSignature[] }>("/api/v1/transport/signatures")
      setHandovers(res.handovers)
      setError(null)
    } catch {
      setError(ts.requestError)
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
    <Card data-testid="handover-panel">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{ts.title}</CardTitle>
        <Button size="sm" variant="outline" onClick={() => void load()} data-testid="handover-refresh">
          <RefreshCw className="size-4" />
          {ts.refresh}
        </Button>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground mb-3 text-xs">{ts.subtitle}</p>
        {loading && <p className="text-muted-foreground text-sm">{t.common.loading}</p>}
        {error && <p className="text-destructive text-sm">{error}</p>}
        {handovers && <HandoverSignaturesList handovers={handovers} />}
      </CardContent>
    </Card>
  )
}
