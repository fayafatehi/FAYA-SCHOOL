"use client"

import { useState } from "react"
import { ClipboardCheck, GraduationCap, Users } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PortalEmpty, PortalError, PortalLoading } from "@/components/app/portal/portal-shell"
import { TeacherAttendancePanel } from "@/components/app/portal/teacher-attendance"
import { bi, type TeacherClass } from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"

/**
 * "My classes" tab: class cards with inline attendance marking and a
 * jump-to-gradebook action.
 */
export function TeacherClasses({
  classes,
  loading,
  error,
  onRetry,
  onOpenGradebook,
}: {
  classes: TeacherClass[]
  loading: boolean
  error: string | null
  onRetry: () => void
  onOpenGradebook: (classId: string) => void
}) {
  const t = useT()
  const tp = t.teacherPortal
  const { locale } = useLocale()

  const [attendanceFor, setAttendanceFor] = useState<TeacherClass | null>(null)

  return (
    <div className="space-y-4">
      {loading ? (
        <PortalLoading rows={4} />
      ) : error ? (
        <PortalError message={error} onRetry={onRetry} />
      ) : classes.length === 0 ? (
        <PortalEmpty title={tp.noClasses} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {classes.map((c) => (
            <div key={c.id} className="flex flex-col gap-3 rounded-lg border p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="truncate text-sm font-semibold">{bi(c.name, c.nameAr, locale)}</h4>
                  <p className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                    <Users className="size-3.5" />
                    <span dir="ltr">{c.studentCount}</span> {tp.students}
                  </p>
                </div>
                {c.isHomeroom && <Badge variant="default">{tp.homeroom}</Badge>}
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={attendanceFor?.id === c.id ? "secondary" : "outline"}
                  onClick={() => setAttendanceFor(attendanceFor?.id === c.id ? null : c)}
                >
                  <ClipboardCheck className="size-3.5" /> {tp.takeAttendance}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onOpenGradebook(c.id)}>
                  <GraduationCap className="size-3.5" /> {tp.openGradebook}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {attendanceFor && !loading && !error && (
        <TeacherAttendancePanel key={attendanceFor.id} classRoom={attendanceFor} />
      )}
    </div>
  )
}
