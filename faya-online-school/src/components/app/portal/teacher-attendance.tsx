"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, ClipboardCheck, Clock, FileQuestion, XCircle } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import {
  ATTENDANCE_STATUSES,
  bi,
  type AttendanceStatus,
  type TeacherClass,
} from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { cn, toDateString } from "@/lib/utils"

interface SessionPayload {
  session: {
    id: string
    status: string
    note: string | null
    records: { studentId: string; status: AttendanceStatus; note: string | null }[]
  } | null
  roster: { id: string; studentNo: string; fullName: string; fullNameAr: string | null }[]
}

const STATUS_STYLES: Record<AttendanceStatus, string> = {
  PRESENT: "bg-emerald-600 text-white",
  ABSENT: "bg-destructive text-white",
  LATE: "bg-amber-500 text-white",
  EXCUSED: "bg-sky-600 text-white",
}

/**
 * Inline attendance marking for one class (roster + status buttons).
 * Prefills from the existing session; saves via POST /api/v1/attendance/sessions.
 */
export function TeacherAttendancePanel({ classRoom }: { classRoom: TeacherClass }) {
  const t = useT()
  const at = t.attendance
  const { locale } = useLocale()

  const [date, setDate] = useState(toDateString(new Date()))
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({})
  const [saving, setSaving] = useState(false)

  const res = usePortalResource<SessionPayload>(() =>
    loadJson(`/api/v1/attendance/sessions?classRoomId=${classRoom.id}&date=${date}`)
  )
  const roster = res.data?.roster ?? []

  // Reload the roster when the picked date changes (loader reads the latest date).
  useEffect(() => {
    res.refetch()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])

  // Prefill marks from the existing session (if any).
  useEffect(() => {
    const m: Record<string, AttendanceStatus> = {}
    for (const r of res.data?.session?.records ?? []) m[r.studentId] = r.status
    setMarks(m)
  }, [res.data])

  async function save() {
    setSaving(true)
    try {
      const records = roster.map((r) => ({ studentId: r.id, status: marks[r.id] ?? "PRESENT" }))
      await apiRequest("/api/v1/attendance/sessions", {
        method: "POST",
        body: JSON.stringify({ classRoomId: classRoom.id, date, records }),
      })
      toast.success(at.saved)
      res.refetch()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function markAll(status: AttendanceStatus) {
    const m: Record<string, AttendanceStatus> = {}
    for (const r of roster) m[r.id] = status
    setMarks(m)
  }

  const statusLabel = (s: AttendanceStatus) => at[s.toLowerCase() as keyof typeof at] as string

  return (
    <PortalSection
      title={`${bi(classRoom.name, classRoom.nameAr, locale)} · ${at.markTitle}`}
      action={
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => markAll("PRESENT")} disabled={roster.length === 0}>
            <CheckCircle2 className="size-3.5" /> {at.present}
          </Button>
          <Button type="button" size="sm" onClick={save} disabled={saving || roster.length === 0}>
            <ClipboardCheck className="size-4" />
            {saving ? t.common.saving : at.save}
          </Button>
        </div>
      }
    >
      <div className="mb-4 flex flex-wrap items-end gap-3 border-b pb-4">
        <div className="space-y-1.5">
          <Label htmlFor="teacher-attendance-date">{at.dateLabel}</Label>
          <Input
            id="teacher-attendance-date"
            type="date"
            dir="ltr"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-44"
          />
        </div>
        <p className="text-muted-foreground pb-2 text-xs">{at.pickHint}</p>
      </div>

      {res.loading ? (
        <PortalLoading />
      ) : res.error ? (
        <PortalError message={res.error} onRetry={res.refetch} />
      ) : roster.length === 0 ? (
        <PortalEmpty title={at.noStudents} />
      ) : (
        <div className="space-y-1.5">
          {roster.map((student, idx) => {
            const current = marks[student.id]
            return (
              <div
                key={student.id}
                className="flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="text-muted-foreground w-5 text-xs">{idx + 1}</span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {locale === "ar" && student.fullNameAr ? student.fullNameAr : student.fullName}
                    </div>
                    <div className="text-muted-foreground font-mono text-[10px]" dir="ltr">
                      {student.studentNo}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`${at.markTitle} — ${student.fullName}`}>
                  {ATTENDANCE_STATUSES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={current === s}
                      onClick={() => setMarks({ ...marks, [student.id]: s })}
                      className={cn(
                        "flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors",
                        current === s ? STATUS_STYLES[s] : "hover:bg-accent border-input text-muted-foreground"
                      )}
                    >
                      {s === "PRESENT" && <CheckCircle2 className="size-3.5" />}
                      {s === "ABSENT" && <XCircle className="size-3.5" />}
                      {s === "LATE" && <Clock className="size-3.5" />}
                      {s === "EXCUSED" && <FileQuestion className="size-3.5" />}
                      {statusLabel(s)}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </PortalSection>
  )
}
