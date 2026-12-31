"use client"

import { useState } from "react"
import { CalendarPlus, ShieldQuestion } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { StudyCoachCard } from "@/components/app/portal/study-coach-card"
import { AchievementsCards } from "@/components/app/portal/achievements-cards"
import { FamilyTransportCard } from "@/components/app/portal/family-transport-card"
import { FamilyHandoverCard } from "@/components/app/portal/family-handover-card"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDate } from "@/lib/utils"
import {
  childClassName,
  childName,
  dueDateOf,
  gradeTypeLabel,
  isLateSubmission,
  moneyOrDash,
  mySubmission,
  refName,
  submissionStatusInfo,
  type ChildSummary,
  type ParentAssignmentItem,
} from "@/components/app/portal/parent-shared"
import { AppointmentRequestDialog } from "@/components/app/portal/parent-appointments"
import { PermissionRequestDialog } from "@/components/app/portal/parent-absences"

/**
 * Overview tab: one card per selected child ("all children" stacks every
 * child) with stat chips, upcoming assignments, recent grades and quick
 * actions (meeting request / permission request).
 */
export function ParentOverview({ selected, allChildren }: { selected: ChildSummary[]; allChildren: ChildSummary[] }) {
  const t = useT()
  const { locale } = useLocale()

  // The child whose card the parent pressed, by student id.
  const [appointmentFor, setAppointmentFor] = useState<string | null>(null)
  const [permissionFor, setPermissionFor] = useState<string | null>(null)
  const permissionChild = allChildren.find((c) => c.studentId === permissionFor)

  return (
    <div className="space-y-4" data-testid="parent-overview">
      <div className="grid gap-4 xl:grid-cols-2">
        {selected.map((child) => {
          const outstanding = child.outstandingBalance ?? null
          const rate = child.attendanceRate ?? null
          const absences = child.absenceCountThisMonth ?? null
          const assignments = (child.upcomingAssignments ?? []).slice(0, 3)
          const grades = (child.recentGrades ?? []).slice(0, 3)

          return (
            <Card key={child.studentId}>
              <CardContent className="p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{childName(child, locale)}</div>
                    <div className="text-muted-foreground text-xs">
                      {t.portal.myClass}: {childClassName(child, locale)}
                    </div>
                  </div>
                  {child.studentNo && (
                    <span className="text-muted-foreground font-mono text-xs" dir="ltr">
                      {child.studentNo}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-muted rounded-lg px-2 py-2 text-center">
                    <div className="text-muted-foreground text-xs">{t.portal.outstanding}</div>
                    <div
                      dir="ltr"
                      className={`font-display text-base font-bold ${
                        outstanding !== null && outstanding > 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {moneyOrDash(outstanding, locale)}
                    </div>
                  </div>
                  <div className="bg-muted rounded-lg px-2 py-2 text-center">
                    <div className="text-muted-foreground text-xs">{t.attendance.rate}</div>
                    <div
                      dir="ltr"
                      className={`font-display text-base font-bold ${
                        rate !== null && rate < 85 ? "text-destructive" : ""
                      }`}
                    >
                      {rate !== null ? `${rate}%` : "—"}
                    </div>
                  </div>
                  <div className="bg-muted rounded-lg px-2 py-2 text-center">
                    <div className="text-muted-foreground text-xs">{t.portal.absent}</div>
                    <div dir="ltr" className={`font-display text-base font-bold ${absences !== null && absences > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>
                      {absences !== null ? absences : "—"}
                    </div>
                  </div>
                </div>

                {/* upcoming assignments for MY child */}
                <div className="mt-4">
                  <div className="text-muted-foreground mb-1.5 text-xs font-medium uppercase">{t.portal.assignmentsDue}</div>
                  {assignments.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t.homework.noAssignments}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {assignments.map((a: ParentAssignmentItem) => {
                        const sub = mySubmission(a, child.studentId)
                        const status = submissionStatusInfo(t, sub)
                        const late = isLateSubmission(dueDateOf(a), sub?.submittedAt)
                        const due = dueDateOf(a)
                        return (
                          <div key={a.id} className="flex items-center justify-between gap-2 border-b pb-1.5 text-sm last:border-0">
                            <div className="min-w-0">
                              <div className="truncate font-medium">{(locale === "ar" ? a.titleAr ?? a.title : a.title) ?? "—"}</div>
                              <div className="text-muted-foreground text-xs">
                                {refName(a.subject, locale)}
                                {due ? ` · ${t.portal.due}: ` : ""}
                                {due && <span dir="ltr">{formatDate(due, locale)}</span>}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {late && <Badge variant="warning">{t.homework.submittedLate}</Badge>}
                              <Badge variant={status.variant === "default" ? "secondary" : status.variant}>{status.label}</Badge>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* recent grades */}
                <div className="mt-4">
                  <div className="text-muted-foreground mb-1.5 text-xs font-medium uppercase">{t.portal.recentGrades}</div>
                  {grades.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t.common.noResults}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {grades.map((g, i) => (
                        <div key={g.id ?? i} className="flex items-center justify-between gap-2 border-b pb-1.5 text-sm last:border-0">
                          <span className="font-medium">{refName(g.subject, locale)}</span>
                          <span className="flex items-center gap-2">
                            <Badge variant="outline">{gradeTypeLabel(t, g.type)}</Badge>
                            <span className="font-display font-bold" dir="ltr">
                              {g.score ?? "—"}/{g.maxScore ?? "—"}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* quick actions */}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAppointmentFor(child.studentId)}
                  >
                    <CalendarPlus className="size-3.5" /> {t.appointments.requestMeeting}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPermissionFor(child.studentId)}
                  >
                    <ShieldQuestion className="size-3.5" /> {t.permissionRequests.newRequest}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* FUT-04: rule-based study coach per child */}
      <StudyCoachCard />

      {/* FUT-09: badge shelf + digital portfolio per child */}
      <AchievementsCards />

      {/* FUT-10: where is my child's bus */}
      <FamilyTransportCard />

      {/* FUT-10 batch 2: signed handover records */}
      <FamilyHandoverCard />

      <AppointmentRequestDialog
        open={appointmentFor !== null}
        onOpenChange={(open) => {
          if (!open) setAppointmentFor(null)
        }}
        defaultStudentId={appointmentFor}
        allChildren={allChildren}
      />
      <PermissionRequestDialog
        open={permissionFor !== null}
        onOpenChange={(open) => {
          if (!open) setPermissionFor(null)
        }}
        studentId={permissionFor}
        studentName={permissionChild ? childName(permissionChild, locale) : undefined}
      />
    </div>
  )
}
