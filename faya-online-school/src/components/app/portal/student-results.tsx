"use client"

import { useState } from "react"
import { Award, Trophy } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, loadJson, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDate } from "@/lib/utils"
import {
  DateText,
  asItems,
  gradeTypeLabel,
  refName,
  type GradeItem,
  type ReportCardItem,
  type TermItem,
} from "@/components/app/portal/student-shared"

/** Results tab: term selector → grades table + per-subject averages, plus report cards. */
export function StudentResults() {
  const t = useT()
  const g = t.grades
  const { locale } = useLocale()

  const terms = usePortalResource(async () => asItems<TermItem>(await loadJson("/api/v1/terms")))
  const termItems = terms.data ?? []
  const [termId, setTermId] = useState<string | null>(null)

  const active = termItems.find((x) => x.isActive) ?? termItems[0] ?? null
  const effectiveTermId = termId ?? active?.id ?? null

  return (
    <div className="space-y-4" data-testid="student-results">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-5">
          <div className="space-y-1.5">
            <Label>{g.selectTerm}</Label>
            {terms.loading ? (
              <PortalLoading rows={1} />
            ) : terms.error ? (
              <PortalError message={terms.error} onRetry={terms.refetch} />
            ) : termItems.length === 0 ? (
              <PortalEmpty title={t.common.noResults} />
            ) : (
              <Select
                value={effectiveTermId ?? undefined}
                onValueChange={(v) => setTermId(v)}
              >
                <SelectTrigger className="w-56">
                  <SelectValue placeholder={g.selectTerm} />
                </SelectTrigger>
                <SelectContent>
                  {termItems.map((term) => (
                    <SelectItem key={term.id} value={term.id}>
                      {refName(locale, { name: term.name, nameAr: term.nameAr })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </CardContent>
      </Card>

      {effectiveTermId ? (
        <TermGrades key={effectiveTermId} termId={effectiveTermId} />
      ) : !terms.loading ? (
        <PortalEmpty title={g.noRecords} />
      ) : null}

      <ReportCardsSection />
    </div>
  )
}

function TermGrades({ termId }: { termId: string }) {
  const t = useT()
  const g = t.grades
  const { locale } = useLocale()

  const grades = usePortalResource(async () =>
    asItems<GradeItem>(await loadJson(`/api/v1/grades?termId=${encodeURIComponent(termId)}`))
  )
  const rows = grades.data ?? []

  const bySubject = new Map<string, { label: string; score: number; max: number; count: number }>()
  for (const r of rows) {
    const label = refName(locale, r.subject)
    const bucket = bySubject.get(label) ?? { label, score: 0, max: 0, count: 0 }
    bucket.score += r.score
    bucket.max += r.maxScore
    bucket.count += 1
    bySubject.set(label, bucket)
  }
  const averages = [...bySubject.values()].sort((a, b) => a.label.localeCompare(b.label))

  if (grades.loading) return <PortalLoading rows={4} />
  if (grades.error) return <PortalError message={grades.error} onRetry={grades.refetch} />
  if (rows.length === 0) return <PortalEmpty title={g.noRecords} />

  return (
    <PortalSection title={t.portal.recentGrades}>
      <div className="w-full overflow-x-auto">
        <table className="w-full text-sm" data-testid="student-grades-table">
          <thead>
            <tr className="text-muted-foreground border-b text-start text-xs">
              <th className="p-2 text-start font-medium">{t.portal.subject}</th>
              <th className="p-2 text-start font-medium">{g.recordType}</th>
              <th className="p-2 text-start font-medium">{g.score}</th>
              <th className="p-2 text-start font-medium">{g.note}</th>
              <th className="p-2 text-start font-medium">{t.common.date}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="p-2">{refName(locale, r.subject)}</td>
                <td className="p-2">
                  <Badge variant="outline">{gradeTypeLabel(g, r.type)}</Badge>
                </td>
                <td className="p-2 font-display font-bold" dir="ltr">
                  {r.score}/{r.maxScore}
                </td>
                <td className="text-muted-foreground max-w-[220px] truncate p-2 text-xs">{r.note || "—"}</td>
                <td className="text-muted-foreground p-2 text-xs">
                  <DateText date={r.createdAt} locale={locale} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {averages.length > 0 && (
        <div className="mt-4">
          <div className="text-muted-foreground mb-2 text-xs font-semibold uppercase">{g.studentAverage}</div>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {averages.map((a) => (
              <li key={a.label} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                <span className="min-w-0 truncate">{a.label}</span>
                <span className="font-display font-bold" dir="ltr">
                  {a.max > 0 ? Math.round((a.score / a.max) * 100) : 0}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </PortalSection>
  )
}

function ReportCardsSection() {
  const t = useT()
  const rc = t.reportCards
  const { locale } = useLocale()

  const cards = usePortalResource(async () => asItems<ReportCardItem>(await loadJson("/api/v1/report-cards")))
  const cardItems = cards.data ?? []

  return (
    <PortalSection title={rc.title}>
      {cards.loading ? (
        <PortalLoading rows={3} />
      ) : cards.error ? (
        <PortalError message={cards.error} onRetry={cards.refetch} />
      ) : cardItems.length === 0 ? (
        <PortalEmpty title={rc.noReportCards} hint={rc.notPublished} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {cardItems.map((card) => (
            <Card key={card.id} className="py-4">
              <CardContent className="space-y-3 px-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="flex items-center gap-2 text-sm font-semibold">
                      <Award className="text-primary size-4" />
                      {rc.term}: {refName(locale, { name: card.term.name, nameAr: card.term.nameAr })}
                    </h4>
                    {card.publishedAt ? (
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        {rc.publishedOn.replace("{date}", "")}
                        <DateText date={card.publishedAt} locale={locale} />
                        {card.version && ` · ${rc.version.replace("{number}", String(card.version.number)).replace("{date}", formatDate(card.version.date, locale))}`}
                      </p>
                    ) : (
                      <p className="text-muted-foreground mt-0.5 text-xs">{rc.notPublished}</p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {card.average !== null && card.average !== undefined && (
                      <Badge variant="success">
                        {rc.average}: <span dir="ltr">{card.average}</span>
                      </Badge>
                    )}
                    {card.rank !== null && card.rank !== undefined && (
                      <Badge variant="info">
                        <Trophy className="size-3" /> {rc.rank}: <span dir="ltr">{card.rank}</span>
                      </Badge>
                    )}
                  </div>
                </div>

                {card.comment ? (
                  <p className="bg-muted/50 rounded-md border px-3 py-2 text-xs">{card.comment}</p>
                ) : null}

                {card.lines.length > 0 && (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-muted-foreground border-b text-start text-xs">
                          <th className="p-2 text-start font-medium">{rc.subject}</th>
                          <th className="p-2 text-start font-medium">{rc.average}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {card.lines.map((line, i) => (
                          <tr key={`${card.id}-${i}`} className="border-b last:border-0">
                            <td className="p-2">{refName(locale, line.subject)}</td>
                            <td className="p-2 font-display font-bold" dir="ltr">
                              {line.average}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </PortalSection>
  )
}
