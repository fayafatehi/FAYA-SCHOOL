"use client"

import { useEffect, useMemo, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { toast } from "sonner"

interface AdminPlan {
  id: string
  date: string
  goals: string
  steps: string
  materials: string | null
  homework: string | null
  notes: string | null
  classRoom: { id: string; name: string; nameAr: string }
  subject: { id: string; name: string; nameAr: string }
  teacher: { fullName: string; fullNameAr: string | null }
}

interface ClassOption {
  id: string
  name: string
  nameAr: string
}

/**
 * D4 — the read list a portal admin never had: every lesson plan of the
 * school, with a filter for class and date. Read-only — opening, editing and
 * deleting stay on the teacher's portal card and the APIs behind them.
 */
export function LessonPlansAdminClient() {
  const t = useT()
  const { locale } = useLocale()
  const a = t.adminLessonPlans
  const lp = t.teacherLessonPlans
  const pick = (en: string, ar: string | null | undefined) => (locale === "ar" && ar ? ar : en)

  const [plans, setPlans] = useState<AdminPlan[]>([])
  const [classes, setClasses] = useState<ClassOption[]>([])
  const [classId, setClassId] = useState("none")
  const [date, setDate] = useState("")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    apiRequest<ClassOption[]>("/api/v1/classes")
      .then((d) => setClasses(Array.isArray(d) ? d : ((d as { items?: ClassOption[] }).items ?? [])))
      .catch(() => setClasses([]))
  }, [])

  const load = async () => {
    setLoading(true)
    try {
      const query = new URLSearchParams()
      if (classId !== "none") query.set("classRoomId", classId)
      if (date) query.set("date", date)
      const qs = query.toString()
      const d = await apiRequest<{ plans: AdminPlan[] }>(`/api/v1/lesson-plans${qs ? `?${qs}` : ""}`)
      setPlans(d.plans)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, date])

  const shown = useMemo(() => plans, [plans])

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={a.title} subtitle={a.subtitle} />

      <Card data-testid="lesson-plans-admin">
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label>{t.attendance.classLabel}</Label>
              <Select value={classId} onValueChange={setClassId}>
                <SelectTrigger className="w-56" data-testid="lesson-plans-admin-class">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {pick(c.name, c.nameAr)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>{a.date}</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" data-testid="lesson-plans-admin-date" />
            </div>
            {(classId !== "none" || date) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setClassId("none")
                  setDate("")
                }}
              >
                {a.clear}
              </Button>
            )}
          </div>

          {loading ? (
            <p className="text-muted-foreground py-6 text-center text-sm">…</p>
          ) : shown.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center text-sm">{a.empty}</p>
          ) : (
            <div className="space-y-2" data-testid="lesson-plans-admin-list">
              {shown.map((plan) => (
                <div key={plan.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-xs font-normal" dir="ltr">
                      {String(plan.date).slice(0, 10)}
                    </Badge>
                    <span className="text-sm font-medium">
                      {pick(plan.classRoom.name, plan.classRoom.nameAr)} — {pick(plan.subject.name, plan.subject.nameAr)}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {a.by}: {pick(plan.teacher.fullName, plan.teacher.fullNameAr)}
                    </span>
                  </div>
                  <p className="text-muted-foreground mt-1 line-clamp-2 text-xs" dir="auto">{plan.goals}</p>
                  <details className="mt-2 text-xs">
                    <summary className="text-primary cursor-pointer">{a.showPlan}</summary>
                    <dl className="mt-2 space-y-2">
                      {(
                        [
                          [lp.goals, plan.goals],
                          [lp.steps, plan.steps],
                          [lp.materials, plan.materials],
                          [lp.homework, plan.homework],
                          [lp.notes, plan.notes],
                        ] as const
                      ).map(([label, text]) =>
                        text ? (
                          <div key={label}>
                            <dt className="font-medium">{label}</dt>
                            <dd className="text-muted-foreground whitespace-pre-wrap break-words" dir="auto">{text}</dd>
                          </div>
                        ) : null
                      )}
                    </dl>
                  </details>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
