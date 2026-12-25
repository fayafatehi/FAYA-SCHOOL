"use client"

import { useT, useLocale } from "@/components/app/locale-provider"
import { PortalSection, PortalEmpty, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

interface CoachRow {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  classRoom: { id: string; name: string; nameAr: string | null } | null
  level: "HIGH" | "MEDIUM" | "LOW"
  score: number
  signals: { code: string; value: number }[]
  weakestSubjects: { name: string; nameAr: string; avgPct: number; review: { title: string; titleAr: string | null } | null }[]
  topAction: { text: string; textAr: string } | null
}

interface TeacherCoachPayload {
  generatedAt: string
  evaluated: number
  students: CoachRow[]
}

const LEVEL_TONE: Record<string, string> = {
  HIGH: "destructive",
  MEDIUM: "default",
  LOW: "secondary",
} as const

function signalText(code: string, value: number, signals: Record<string, string>): string {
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

function bi(locale: string, en: string, ar: string | null | undefined): string {
  return locale === "ar" && ar ? ar : en
}

/**
 * FUT-04 batch 2: teacher-facing coaching card. Which students in my classes
 * need attention first, why (the same FUT-06 signals the early-warning card
 * shows), their weakest subjects and the study-coach first step to give them.
 * Deterministic rule output — no model calls (the app holds no LLM keys).
 */
export function TeacherCoachCard({ limit = 10 }: { limit?: number }) {
  const t = useT()
  const { locale } = useLocale()
  const tc = t.teacherCoach
  const ew = t.earlyWarning

  const resource = usePortalResource<TeacherCoachPayload>(() => loadJson<TeacherCoachPayload>("/api/v1/assistant/teacher-coach"))

  if (resource.loading) return null
  if (resource.error || !resource.data) return null

  const rows = resource.data.students.slice(0, limit)
  if (rows.length === 0) {
    // No classes at all → nothing to coach; a silent card keeps the overview clean.
    if (resource.data.evaluated === 0) return null
    return (
      <PortalSection title={tc.title}>
        <PortalEmpty title={tc.allClear} hint={tc.allClearHint} />
      </PortalSection>
    )
  }

  return (
    <PortalSection title={tc.title}>
      <div className="space-y-3" data-testid="teacher-coach-card">
        {rows.map((row) => (
          <div key={row.studentId} className="border-b pb-3 last:border-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{bi(locale, row.fullName, row.fullNameAr)}</span>
              <span className="text-muted-foreground font-mono text-xs" dir="ltr">
                {row.studentNo}
              </span>
              {row.classRoom && (
                <span className="text-muted-foreground text-xs">{bi(locale, row.classRoom.name, row.classRoom.nameAr)}</span>
              )}
              <Badge variant={(LEVEL_TONE[row.level] ?? "secondary") as "destructive" | "default" | "secondary"} className="text-xs font-normal">
                {ew.level[row.level]}
              </Badge>
            </div>
            {row.signals.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {row.signals.map((s) => (
                  <Badge key={s.code} variant="outline" className="text-xs font-normal">
                    {signalText(s.code, s.value, ew.signals as unknown as Record<string, string>)}
                  </Badge>
                ))}
              </div>
            )}
            {row.weakestSubjects.length > 0 && (
              <p className={cn("text-muted-foreground mt-1 text-xs")}>
                {tc.weakestSubjects}:{" "}
                {row.weakestSubjects.map((s) => `${bi(locale, s.name, s.nameAr)} (${s.avgPct}%)`).join(locale === "ar" ? "، " : ", ")}
              </p>
            )}
            {row.weakestSubjects.some((s) => s.review) && (
              <p className="text-muted-foreground mt-1 text-xs">
                {tc.reviewFirst}:{" "}
                {row.weakestSubjects
                  .filter((s) => s.review)
                  .map((s) => `${bi(locale, s.name, s.nameAr)} — “${bi(locale, s.review!.title, s.review!.titleAr)}”`)
                  .join(locale === "ar" ? "، " : ", ")}
              </p>
            )}
            {row.topAction && (
              <p className="mt-1 text-xs">
                <span className="font-medium">{tc.suggestedStep}: </span>
                {bi(locale, row.topAction.text, row.topAction.textAr)}
              </p>
            )}
          </div>
        ))}
      </div>
    </PortalSection>
  )
}
