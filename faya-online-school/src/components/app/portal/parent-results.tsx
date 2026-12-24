"use client"

import { useEffect, useMemo, useState } from "react"

import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DataTable } from "@/components/app/data-table"
import { loadJson, PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDate } from "@/lib/utils"
import {
  gradeTypeLabel,
  listOf,
  refName,
  reportCardPublishedOn,
  reportCardTermName,
  useKeyedResource,
  type ChildSummary,
  type GradeItem,
  type ReportCardItem,
  type TermItem,
} from "@/components/app/portal/parent-shared"

/**
 * Results tab: term selector + grades table + subject averages +
 * published report cards for MY selected child.
 */
export function ParentResults({ child }: { child: ChildSummary }) {
  const t = useT()
  const { locale } = useLocale()
  const studentId = child.studentId

  // terms — shape may be a bare array or { items: [...] }
  const terms = usePortalResource<TermItem[]>(async () => listOf<TermItem>(await loadJson("/api/v1/terms")))
  const termItems = useMemo(() => terms.data ?? [], [terms.data])
  const [termId, setTermId] = useState<string | null>(null)

  useEffect(() => {
    if (!termId && termItems.length > 0) {
      setTermId(termItems.find((x) => x.isActive)?.id ?? termItems[0].id)
    }
  }, [termItems, termId])

  const grades = useKeyedResource<GradeItem[]>(termId ? `${studentId}|${termId}` : null, async () => {
    // Spec: grades are always fetched per term — wait for the term selection.
    if (!termId) return []
    const params = new URLSearchParams({ studentId, termId })
    return listOf<GradeItem>(await loadJson(`/api/v1/grades?${params}`))
  })

  const reportCards = useKeyedResource<ReportCardItem[]>(studentId, async () =>
    listOf<ReportCardItem>(await loadJson(`/api/v1/report-cards?studentId=${encodeURIComponent(studentId)}`))
  )

  const gradeItems = grades.data ?? []
  const reportCardItems = reportCards.data ?? []

  // per-subject weighted average (sum score / sum maxScore)
  const averages = (() => {
    const map = new Map<string, { sumScore: number; sumMax: number }>()
    for (const g of gradeItems) {
      const label = refName(g.subject, locale)
      if (label === "—") continue
      if (typeof g.score !== "number" || typeof g.maxScore !== "number" || g.maxScore <= 0) continue
      const entry = map.get(label) ?? { sumScore: 0, sumMax: 0 }
      entry.sumScore += g.score
      entry.sumMax += g.maxScore
      map.set(label, entry)
    }
    return Array.from(map.entries()).map(([subject, v]) => ({
      subject,
      percent: v.sumMax > 0 ? Math.round((v.sumScore / v.sumMax) * 1000) / 10 : null,
    }))
  })()

  return (
    <div className="space-y-4" data-testid="parent-results">
      <PortalSection
        title={`${t.grades.title} — ${locale === "ar" ? child.fullNameAr ?? child.fullName ?? "—" : child.fullName ?? "—"}`}
        action={
          terms.loading ? (
            <span className="text-muted-foreground text-xs">{t.common.loading}</span>
          ) : termItems.length > 0 ? (
            <Select value={termId ?? undefined} onValueChange={(v) => setTermId(v)}>
              <SelectTrigger size="sm" className="w-44" aria-label={t.grades.selectTerm}>
                <SelectValue placeholder={t.grades.selectTerm} />
              </SelectTrigger>
              <SelectContent>
                {termItems.map((term) => (
                  <SelectItem key={term.id} value={term.id}>
                    {locale === "ar" ? term.nameAr ?? term.name : term.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : terms.error ? (
            <span className="text-destructive text-xs">{terms.error}</span>
          ) : null
        }
      >
        {grades.loading || !termId ? (
          <PortalLoading rows={3} />
        ) : grades.error ? (
          <PortalError message={grades.error} onRetry={grades.refetch} />
        ) : gradeItems.length === 0 ? (
          <PortalEmpty title={t.grades.noRecords} />
        ) : (
          <>
            <DataTable<GradeItem>
              rows={gradeItems}
              empty={t.grades.noRecords}
              columns={[
                { key: "subject", header: t.portal.subject, render: (g) => refName(g.subject, locale) },
                { key: "type", header: t.grades.recordType, render: (g) => <Badge variant="outline">{gradeTypeLabel(t, g.type)}</Badge> },
                {
                  key: "score",
                  header: t.grades.score,
                  render: (g) => (
                    <span className="font-display font-semibold" dir="ltr">
                      {g.score ?? "—"} / {g.maxScore ?? "—"}
                    </span>
                  ),
                },
                { key: "note", header: t.grades.note, render: (g) => g.note || "—" },
                { key: "createdAt", header: t.common.date, render: (g) => <span dir="ltr">{formatDate(g.createdAt, locale)}</span> },
              ]}
            />

            {averages.length > 0 && (
              <div className="mt-4">
                <div className="text-muted-foreground mb-1.5 text-xs font-medium uppercase">{t.grades.studentAverage}</div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {averages.map((a) => (
                    <div key={a.subject} className="bg-muted flex items-center justify-between rounded-lg px-3 py-2 text-sm">
                      <span className="truncate font-medium">{a.subject}</span>
                      <span className="font-display font-bold" dir="ltr">
                        {a.percent !== null ? `${a.percent}%` : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </PortalSection>

      <PortalSection title={t.reportCards.title}>
        {reportCards.loading ? (
          <PortalLoading rows={2} />
        ) : reportCards.error ? (
          <PortalError message={reportCards.error} onRetry={reportCards.refetch} />
        ) : reportCardItems.length === 0 ? (
          <PortalEmpty title={t.reportCards.noReportCards} />
        ) : (
          <div className="space-y-3">
            {reportCardItems.map((rc, i) => {
              const published = reportCardPublishedOn(rc)
              return (
                <div key={rc.id ?? i} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold">{reportCardTermName(rc, locale)}</div>
                    {published && (
                      <div className="text-muted-foreground text-xs">
                        {t.reportCards.publishedOn.replace("{date}", formatDate(published, locale))}
                        {rc.version && ` · ${t.reportCards.version.replace("{number}", String(rc.version.number)).replace("{date}", formatDate(rc.version.date, locale))}`}
                      </div>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <div className="bg-muted rounded-lg px-3 py-2 text-center">
                      <div className="text-muted-foreground text-xs">{t.reportCards.average}</div>
                      <div className="font-display font-bold" dir="ltr">
                        {rc.average ?? "—"}
                      </div>
                    </div>
                    <div className="bg-muted rounded-lg px-3 py-2 text-center">
                      <div className="text-muted-foreground text-xs">{t.reportCards.rank}</div>
                      <div className="font-display font-bold" dir="ltr">
                        {rc.rank ?? "—"}
                      </div>
                    </div>
                  </div>
                  {rc.comment && (
                    <div className="mt-2 text-sm">
                      <span className="text-muted-foreground">{t.reportCards.comment}: </span>
                      {rc.comment}
                    </div>
                  )}
                  {(rc.lines ?? []).length > 0 && (
                    <div className="mt-3">
                      <div className="text-muted-foreground mb-1.5 text-xs font-medium uppercase">{t.reportCards.lines}</div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b">
                              <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.reportCards.subject}</th>
                              <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.grades.studentAverage}</th>
                              <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">#</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(rc.lines ?? []).map((line, li) => (
                              <tr key={line.classSubjectId ?? li} className="border-b last:border-0">
                                <td className="px-2 py-1.5">{refName(line.subject, locale)}</td>
                                <td className="font-display px-2 py-1.5 font-semibold" dir="ltr">
                                  {typeof line.average === "number" ? `${line.average.toFixed(1)}%` : "—"}
                                </td>
                                <td className="px-2 py-1.5" dir="ltr">
                                  {line.recordCount ?? "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>
    </div>
  )
}
