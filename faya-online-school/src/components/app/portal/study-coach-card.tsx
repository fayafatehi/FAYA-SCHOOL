"use client"

import { useT, useLocale } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { Badge } from "@/components/ui/badge"
import type { CoachCard } from "@/lib/study-coach"

interface StudyCoachPayload {
  role: string
  generatedAt: string
  students: CoachCard[]
}

function pick(locale: string, en: string, ar: string | null | undefined): string {
  return locale === "ar" && ar ? ar : en
}

function formatDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale === "ar" ? "ar" : "en-GB", { day: "numeric", month: "short" })
}

const LEVEL_VARIANT = {
  HIGH: "destructive",
  MEDIUM: "warning",
  LOW: "secondary",
} as const

/**
 * FUT-04 batch 1: rule-based study coach card for the student and parent
 * portals. Fetches GET /api/v1/assistant/study-coach (role-scoped server
 * side) and renders the deterministic next-step plan built from FUT-06
 * signals, weakest subjects and upcoming homework.
 */
export function StudyCoachCard() {
  const t = useT()
  const sc = t.studyCoach
  const { locale } = useLocale()

  const resource = usePortalResource<StudyCoachPayload>(() =>
    loadJson<StudyCoachPayload>("/api/v1/assistant/study-coach")
  )

  if (resource.loading) return null
  if (resource.error || !resource.data) return null

  const cards = resource.data.students
  const role = resource.data.role
  if (cards.length === 0) {
    return (
      <PortalSection title={sc.title}>
        <PortalEmpty title={sc.empty} hint={sc.emptyHint} />
      </PortalSection>
    )
  }

  return (
    <PortalSection title={sc.title}>
      <div className="space-y-4" data-testid="study-coach-card">
        {cards.map((card) => (
          <div key={card.studentId} className="border-b pb-4 last:border-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="truncate text-sm font-medium">
                {pick(locale, card.fullName, card.fullNameAr)}
                {resource.data && role === "PARENT" && <span className="text-muted-foreground font-normal"> · {card.studentNo}</span>}
              </div>
              <Badge variant={LEVEL_VARIANT[card.level]}>{t.earlyWarning.level[card.level]}</Badge>
            </div>
            <p className="text-muted-foreground mt-1 text-sm">{pick(locale, card.headline, card.headlineAr)}</p>
            {card.actions.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-medium">{sc.actions}</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
                  {card.actions.map((a) => (
                    <li key={a.code}>{pick(locale, a.text, a.textAr)}</li>
                  ))}
                </ol>
              </div>
            )}
            {card.weakestSubjects.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <span className="text-xs font-medium">{sc.weakSubjects}</span>
                {card.weakestSubjects.map((s) => (
                  <Badge key={s.name} variant="outline" className="text-[11px] font-normal">
                    {pick(locale, s.name, s.nameAr)} <span dir="ltr">{s.avgPct}%</span>
                  </Badge>
                ))}
              </div>
            )}
            {card.nextDue.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-medium">{sc.nextDue}</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {card.nextDue.map((d) => (
                    <li key={d.title} className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate">{pick(locale, d.title, d.titleAr)}</span>
                      <span className="text-muted-foreground shrink-0 text-xs" dir="ltr">
                        {formatDate(d.dueDate, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
      </div>
    </PortalSection>
  )
}
