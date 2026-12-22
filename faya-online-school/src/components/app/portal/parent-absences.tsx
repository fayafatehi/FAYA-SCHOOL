"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Plus } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { apiRequest } from "@/components/app/api-client"
import { loadJson, PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDate } from "@/lib/utils"
import {
  approvalStatusInfo,
  attendanceStatusInfo,
  listOf,
  monthLabel,
  permissionStatusInfo,
  permissionTypeInfo,
  useKeyedResource,
  type AbsenceMonth,
  type AbsenceRecord,
  type ChildSummary,
  type PermissionRequestItem,
} from "@/components/app/portal/parent-shared"

interface AbsencesResponse {
  student?: Record<string, unknown>
  monthly?: AbsenceMonth[]
  records?: AbsenceRecord[]
}

const REQUEST_TYPES = ["EARLY_PICKUP", "LEAVE", "VISITOR", "OTHER"] as const

/**
 * Permission request dialog (shared: absences tab + overview quick action).
 * POST /api/v1/permission-requests { studentId, type, details? }
 */
export function PermissionRequestDialog({
  open,
  onOpenChange,
  studentId,
  studentName,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  studentId: string | null
  studentName?: string
  onCreated?: () => void
}) {
  const t = useT()
  const [type, setType] = useState<string>("EARLY_PICKUP")
  const [details, setDetails] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      setType("EARLY_PICKUP")
      setDetails("")
      setSaving(false)
    }
  }, [open])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!studentId) return
    setSaving(true)
    try {
      await apiRequest("/api/v1/permission-requests", {
        method: "POST",
        body: JSON.stringify({ studentId, type, details: details.trim() ? details.trim() : undefined }),
      })
      toast.success(t.permissionRequests.submitted)
      onOpenChange(false)
      onCreated?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.permissionRequests.newRequest}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          {studentName && (
            <div className="bg-muted rounded-md px-3 py-2 text-sm">
              <span className="text-muted-foreground">{t.portal.child}: </span>
              <span className="font-medium">{studentName}</span>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pr-type">{t.permissionRequests.requestType}</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger id="pr-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REQUEST_TYPES.map((rt) => (
                  <SelectItem key={rt} value={rt}>
                    {permissionTypeInfo(t, rt)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-details">
              {t.permissionRequests.details} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
            </Label>
            <Textarea id="pr-details" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={saving || !studentId}>
              {saving ? t.common.saving : t.permissionRequests.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Absences tab: monthly attendance summary + recent absence records
 * (with approval status) + my permission requests (create + list).
 */
export function ParentAbsences({ child }: { child: ChildSummary }) {
  const t = useT()
  const { locale } = useLocale()
  const studentId = child.studentId

  const absences = useKeyedResource<AbsencesResponse | null>(studentId, async () => {
    const data = await loadJson<AbsencesResponse>(`/api/v1/portal/absences?studentId=${encodeURIComponent(studentId)}`)
    return data ?? null
  })

  const requests = usePortalResource<PermissionRequestItem[]>(async () =>
    listOf<PermissionRequestItem>(await loadJson("/api/v1/permission-requests"))
  )
  const requestItems = requests.data ?? []

  const [dialogOpen, setDialogOpen] = useState(false)

  const monthly: AbsenceMonth[] = absences.data?.monthly ?? []
  const records: AbsenceRecord[] = absences.data?.records ?? []

  return (
    <div className="space-y-4" data-testid="parent-absences">
      <PortalSection title={t.attendance.tabSummary}>
        {absences.loading ? (
          <PortalLoading rows={3} />
        ) : absences.error ? (
          <PortalError message={absences.error} onRetry={absences.refetch} />
        ) : monthly.length === 0 ? (
          <PortalEmpty title={t.attendance.noSummary} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.attendance.monthLabel}</th>
                  <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.attendance.presentShort}</th>
                  <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.attendance.lateShort}</th>
                  <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.attendance.absentShort}</th>
                  <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.attendance.excusedShort}</th>
                  <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.attendance.rate}</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((m, i) => (
                  <tr key={m.month ?? i} className="border-b last:border-0">
                    <td className="px-2 py-1.5" dir="ltr">{monthLabel(m.month, locale)}</td>
                    <td className="px-2 py-1.5" dir="ltr">{m.present ?? "—"}</td>
                    <td className="px-2 py-1.5" dir="ltr">{m.late ?? "—"}</td>
                    <td className="px-2 py-1.5" dir="ltr">{m.absent ?? "—"}</td>
                    <td className="px-2 py-1.5" dir="ltr">{m.excused ?? "—"}</td>
                    <td className="px-2 py-1.5">
                      <span dir="ltr" className={`font-medium ${m.rate != null && m.rate < 85 ? "text-destructive" : ""}`}>
                        {m.rate != null ? `${m.rate}%` : "—"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PortalSection>

      <PortalSection title={t.absence.title}>
        {absences.loading ? (
          <PortalLoading rows={3} />
        ) : absences.error ? (
          <PortalError message={absences.error} onRetry={absences.refetch} />
        ) : records.length === 0 ? (
          <PortalEmpty title={t.common.noResults} />
        ) : (
          <div className="space-y-2">
            {records.slice(0, 20).map((r, i) => {
              const st = attendanceStatusInfo(t, r.status)
              const approval = approvalStatusInfo(t, r.approvalStatus)
              return (
                <div key={r.id ?? i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium" dir="ltr">{formatDate(r.date, locale)}</span>
                      <Badge variant={st.variant === "default" ? "secondary" : st.variant}>{st.label}</Badge>
                      {r.minutesLate != null && r.minutesLate > 0 && (
                        <span className="text-muted-foreground text-xs">
                          {t.checkin.minutesLate}: <span dir="ltr">{r.minutesLate}</span>
                        </span>
                      )}
                    </div>
                    {r.absenceReason && (
                      <div className="text-muted-foreground mt-1 text-xs">
                        {t.absence.reason}: {r.absenceReason}
                      </div>
                    )}
                  </div>
                  <Badge variant={approval.variant === "default" ? "secondary" : approval.variant}>{approval.label}</Badge>
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>

      <PortalSection
        title={t.permissionRequests.myRequests}
        action={
          <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)}>
            <Plus className="size-3.5" /> {t.permissionRequests.newRequest}
          </Button>
        }
      >
        {requests.loading ? (
          <PortalLoading rows={2} />
        ) : requests.error ? (
          <PortalError message={requests.error} onRetry={requests.refetch} />
        ) : requestItems.length === 0 ? (
          <PortalEmpty title={t.permissionRequests.noRequests} />
        ) : (
          <div className="space-y-2">
            {requestItems.map((r, i) => {
              const status = permissionStatusInfo(t, r.status)
              return (
                <div key={r.id ?? i} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{permissionTypeInfo(t, r.type)}</span>
                      {r.student && (
                        <span className="text-muted-foreground text-xs">
                          {t.portal.child}: {(locale === "ar" ? r.student.fullNameAr ?? r.student.fullName : r.student.fullName) ?? "—"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {r.decidedAt && (
                        <span className="text-muted-foreground text-xs" dir="ltr">
                          {formatDate(r.decidedAt, locale)}
                        </span>
                      )}
                      <Badge variant={status.variant === "default" ? "secondary" : status.variant}>{status.label}</Badge>
                    </div>
                  </div>
                  {r.details && <div className="text-muted-foreground mt-1.5 text-sm">{r.details}</div>}
                  {r.decisionNote && (
                    <div className="bg-muted mt-2 rounded-md px-2.5 py-1.5 text-xs">
                      <span className="font-medium">{t.permissionRequests.decisionNote}: </span>
                      {r.decisionNote}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>

      <PermissionRequestDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        studentId={studentId}
        studentName={locale === "ar" ? child.fullNameAr ?? child.fullName ?? undefined : child.fullName ?? undefined}
        onCreated={requests.refetch}
      />
    </div>
  )
}
