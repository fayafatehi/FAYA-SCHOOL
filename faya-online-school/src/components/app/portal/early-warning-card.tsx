"use client"

import { Badge } from "@/components/ui/badge"
import { useT } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import type { EarlyWarningRow, EarlyWarningSummary } from "@/lib/early-warning-server"

interface EarlyWarningPayload {
  role: string
  generatedAt: string
  summary: EarlyWarningSummary
  students: EarlyWarningRow[]
}

const LEVEL_VARIANT = {
  HIGH: "destructive",
  MEDIUM: "warning",
  LOW: "secondary",
} as const

function signalText(
  code: string,
  value: number,
  signals: Record<string, string>
): string {
  const template = signals[code]
  if (!template) return code
  const formatted =
    code === "ATTENDANCE_LOW"
      ? `${value}%`
      : code === "MISSING_SUBMISSIONS"
        ? `${Math.round(value * 100)}%`
        : String(value)
  return template.replace("{value}", formatted)
}

/**
 * FUT-06 batch 2: early difficulty warning card for the teacher portal. Never
 * show it to a family: it holds risk levels and scores. Fetches GET /api/v1/analytics/early-warning (role-scoped server
 * side) and shows the strongest signals; LOW-only scopes render nothing.
 */
export function EarlyWarningCard({ limit = 5 }: { limit?: number }) {
  const t = useT()
  const ew = t.earlyWarning

  const resource = usePortalResource<EarlyWarningPayload>(() =>
    loadJson<EarlyWarningPayload>("/api/v1/analytics/early-warning")
  )

  if (resource.loading) return null
  if (resource.error || !resource.data) return null

  const top = resource.data.students.filter((r) => r.level !== "LOW").slice(0, limit)
  if (top.length === 0) {
    return (
      <PortalSection title={ew.title}>
        <PortalEmpty title={ew.empty} hint={ew.emptyHint} />
      </PortalSection>
    )
  }

  return (
    <PortalSection title={ew.title}>
      <div className="flex flex-wrap gap-2">
        <Badge variant="destructive">
          {resource.data.summary.high} {ew.summaryHigh}
        </Badge>
        <Badge variant="warning">
          {resource.data.summary.medium} {ew.summaryMedium}
        </Badge>
        <Badge variant="secondary">
          {resource.data.summary.low} {ew.summaryLow}
        </Badge>
      </div>
      <div className="space-y-3" data-testid="early-warning-card">
        {top.map((row) => (
          <div key={row.studentId} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 last:border-0 last:pb-0">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{row.fullName}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {row.signals.map((s) => (
                  <Badge key={s.code} variant="outline" className="text-xs font-normal">
                    {signalText(s.code, s.value, ew.signals as unknown as Record<string, string>)}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-muted-foreground text-xs">
                {ew.score}: <span dir="ltr">{row.score}</span>
              </span>
              <Badge variant={LEVEL_VARIANT[row.level]}>{ew.level[row.level]}</Badge>
            </div>
          </div>
        ))}
      </div>
    </PortalSection>
  )
}
