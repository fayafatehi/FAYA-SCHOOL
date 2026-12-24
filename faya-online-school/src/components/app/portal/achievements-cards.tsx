"use client"

import { useT, useLocale } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { Badge } from "@/components/ui/badge"

interface AchievementBadge {
  id: string
  awardedAt: string
  note: string | null
  auto: boolean
  code: string
  name: string
  nameAr: string
  description: string | null
  descriptionAr: string | null
  icon: string
  color: string
}

interface AchievementPortfolioItem {
  id: string
  kind: string
  title: string
  titleAr: string | null
  description: string | null
  descriptionAr: string | null
  url: string | null
  date: string
}

interface AchievementsPayload {
  role: string
  students: {
    studentId: string
    fullName: string
    fullNameAr: string | null
    studentNo: string
    badges: AchievementBadge[]
    portfolio: AchievementPortfolioItem[]
  }[]
}

function pick(locale: string, en: string, ar: string | null | undefined): string {
  return locale === "ar" && ar ? ar : en
}

function formatDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale === "ar" ? "ar" : "en-GB", { day: "numeric", month: "short", year: "numeric" })
}

/**
 * FUT-09: the badge shelf and the digital portfolio for the student and
 * parent portals. One fetch of the role-scoped /api/v1/assistant/achievements
 * feeds both sections; for a parent the two cards repeat per child, exactly
 * like the study coach card does.
 */
export function AchievementsCards() {
  const t = useT()
  const { locale } = useLocale()
  const a = t.achievements

  const resource = usePortalResource<AchievementsPayload>(() => loadJson<AchievementsPayload>("/api/v1/assistant/achievements"))

  if (resource.loading) return null
  if (resource.error || !resource.data) return null

  const students = resource.data.students

  return (
    <>
      {students.map((student) => {
        const label = pick(locale, student.fullName, student.fullNameAr)
        const multiple = students.length > 1
        return (
          <div key={student.studentId} className="space-y-3" data-testid={`achievements-${student.studentId}`}>
            {/* --- badge shelf --- */}
            <PortalSection title={multiple ? `${a.badgesTitle} · ${label}` : a.badgesTitle}>
              {student.badges.length === 0 ? (
                <PortalEmpty title={a.badgesEmpty} hint={a.badgesEmptyHint} />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2" data-testid="badge-shelf">
                  {student.badges.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-start gap-3 rounded-lg border p-3"
                      style={{ borderColor: `${b.color}55` }}
                      title={pick(locale, b.description ?? "", b.descriptionAr)}
                    >
                      <span className="text-2xl leading-none" aria-hidden>
                        {b.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{pick(locale, b.name, b.nameAr)}</p>
                        <p className="text-muted-foreground text-xs">
                          {formatDate(b.awardedAt, locale)} · {b.auto ? a.autoAward : a.manualAward}
                        </p>
                        {b.note && <p className="text-muted-foreground mt-1 text-xs">{b.note}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </PortalSection>

            {/* --- digital portfolio --- */}
            <PortalSection title={multiple ? `${a.portfolioTitle} · ${label}` : a.portfolioTitle}>
              {student.portfolio.length === 0 ? (
                <PortalEmpty title={a.portfolioEmpty} hint={a.portfolioEmptyHint} />
              ) : (
                <div className="space-y-3" data-testid="portfolio-list">
                  {student.portfolio.map((item) => (
                    <div key={item.id} className="border-b pb-3 last:border-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-xs font-normal">{(a.kindLabels as Record<string, string>)[item.kind] ?? item.kind}</Badge>
                        <span className="text-sm font-medium">{pick(locale, item.title, item.titleAr)}</span>
                        <span className="text-muted-foreground text-xs" dir="ltr">{formatDate(item.date, locale)}</span>
                      </div>
                      {pick(locale, item.description ?? "", item.descriptionAr) && (
                        <p className="text-muted-foreground mt-1 text-sm">{pick(locale, item.description ?? "", item.descriptionAr)}</p>
                      )}
                      {item.url && (
                        <a className="text-primary mt-1 inline-block text-xs underline underline-offset-2" href={item.url} target="_blank" rel="noreferrer">
                          {a.openLink}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </PortalSection>
          </div>
        )
      })}
    </>
  )
}
