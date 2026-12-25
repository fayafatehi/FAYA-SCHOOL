"use client"

import { useCallback, useEffect, useState } from "react"
import { Award } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { bi, type TeacherSummary } from "@/components/app/portal/teacher-shared"

// C4 — teachers give and take back badges for the students of their OWN
// classes: hasPortalAdminRole or a teacher whose classes include the
// student's current class. A badge given by hand NEEDS a reason. A taken-back
// badge keeps its row (who and when) and is never re-awarded automatically;
// giving it again by hand revives it.

interface BadgeDefinitionRow {
  id: string
  code: string
  name: string
  nameAr: string
  icon: string | null
  isActive: boolean
}

interface HeldBadgeRow {
  id: string
  awardedAt: string
  note: string | null
  auto: boolean
  badge: { id: string; code: string; name: string; nameAr: string; icon: string | null }
}

export function TeacherBadgesCard({ summary }: { summary: TeacherSummary }) {
  const t = useT()
  const a = t.adminAchievements
  const { locale } = useLocale()
  const classes = summary.classes

  const [definitions, setDefinitions] = useState<BadgeDefinitionRow[]>([])
  const [classId, setClassId] = useState(classes[0]?.id ?? "none")
  const [students, setStudents] = useState<{ id: string; fullName: string; fullNameAr: string | null; studentNo: string }[]>([])
  const [studentId, setStudentId] = useState("none")
  const [badgeId, setBadgeId] = useState("none")
  const [reason, setReason] = useState("")
  const [held, setHeld] = useState<HeldBadgeRow[]>([])
  const [busy, setBusy] = useState(false)

  const loadDefinitions = useCallback(async () => {
    try {
      const d = await apiRequest<{ items: BadgeDefinitionRow[] }>("/api/v1/badges/definitions")
      setDefinitions(d.items.filter((x) => x.isActive))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }, [t.common.errorGeneric])

  useEffect(() => {
    loadDefinitions()
  }, [loadDefinitions])

  // The roster of the chosen class (the teacher's own classes only — the API
  // refuses anything else for a teacher).
  useEffect(() => {
    if (classId === "none") {
      setStudents([])
      return
    }
    apiRequest<{ items: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }[] }>(`/api/v1/students?classRoomId=${classId}&pageSize=200`)
      .then((d) => setStudents(d.items))
      .catch((err) => toast.error(err instanceof Error ? err.message : t.common.errorGeneric))
  }, [classId, t.common.errorGeneric])

  const loadHeld = useCallback(async () => {
    setHeld([])
    if (studentId === "none") return
    try {
      const d = await apiRequest<{ items: HeldBadgeRow[] }>(`/api/v1/students/${studentId}/badges`)
      setHeld(d.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }, [studentId, t.common.errorGeneric])

  useEffect(() => {
    loadHeld()
  }, [loadHeld])

  const award = async () => {
    if (studentId === "none" || badgeId === "none") return
    // C4: a badge given by hand NEEDS a reason — the API refuses without one.
    if (!reason.trim()) {
      toast.error(a.reasonRequired)
      return
    }
    setBusy(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/badges`, { method: "POST", body: JSON.stringify({ badgeId, note: reason.trim() }) })
      toast.success(t.common.saved)
      setReason("")
      loadHeld()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (badgeRowId: string) => {
    if (studentId === "none") return
    setBusy(true)
    try {
      await apiRequest(`/api/v1/students/${studentId}/badges/${badgeRowId}`, { method: "DELETE" })
      toast.success(a.revoked)
      loadHeld()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card data-testid="teacher-badges-card">
      <CardContent className="pt-6">
        <div className="mb-3 flex items-center gap-2">
          <Award className="text-primary size-4" />
          <h3 className="text-sm font-semibold">{a.teacherTitle}</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t.attendance.classLabel}</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {bi(c.name, c.nameAr, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{a.student}</Label>
            <Select value={studentId} onValueChange={setStudentId}>
              <SelectTrigger>
                <SelectValue placeholder={t.common.select} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">—</SelectItem>
                {students.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {bi(s.fullName, s.fullNameAr, locale)} · {s.studentNo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{a.badge}</Label>
            <Select value={badgeId} onValueChange={setBadgeId}>
              <SelectTrigger>
                <SelectValue placeholder={t.common.select} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">—</SelectItem>
                {definitions.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.icon} {bi(d.name, d.nameAr, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{a.note}</Label>
            <Input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder={a.notePlaceholder} data-testid="teacher-badge-reason" />
          </div>
        </div>
        <Button
          className="mt-3"
          onClick={award}
          disabled={busy || studentId === "none" || badgeId === "none" || !reason.trim()}
          data-testid="teacher-badge-award"
        >
          {a.award}
        </Button>

        {studentId !== "none" && (
          <div className="mt-4 space-y-2 border-t pt-3" data-testid="teacher-badge-shelf">
            {held.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t.achievements.badgesEmpty}</p>
            ) : (
              held.map((h) => (
                <div key={h.id} className="flex items-center gap-2 text-sm">
                  <span aria-hidden>{h.badge.icon}</span>
                  <span className="font-medium">{bi(h.badge.name, h.badge.nameAr, locale)}</span>
                  <span className="text-muted-foreground text-xs" dir="ltr">
                    {h.awardedAt.slice(0, 10)}
                  </span>
                  {h.auto ? <Badge variant="secondary">{t.achievements.autoAward}</Badge> : null}
                  <span className="text-muted-foreground min-w-0 truncate text-xs">{h.note}</span>
                  <Button variant="outline" size="sm" className="ms-auto" disabled={busy} onClick={() => revoke(h.badge.id)} data-testid="teacher-badge-revoke">
                    {a.revoke}
                  </Button>
                </div>
              ))
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
