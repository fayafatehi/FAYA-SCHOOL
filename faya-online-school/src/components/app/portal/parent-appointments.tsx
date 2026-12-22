"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { CalendarPlus, Check, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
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
import { formatDateTime } from "@/lib/utils"
import {
  appointmentStatusInfo,
  childName,
  listOf,
  teacherNameOf,
  type AppointmentItem,
  type ChildSummary,
  type ContactItem,
} from "@/components/app/portal/parent-shared"

/**
 * Meeting request dialog (shared: appointments tab + overview quick action).
 * Teacher list comes from /api/v1/messages/contacts (role === "TEACHER").
 * POST /api/v1/appointments { teacherId, studentId?, preferredAt, reason }
 */
export function AppointmentRequestDialog({
  open,
  onOpenChange,
  defaultStudentId,
  allChildren,
  contextLabel,
  onSent,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultStudentId?: string | null
  allChildren?: ChildSummary[]
  contextLabel?: string
  onSent?: () => void
}) {
  const t = useT()
  const { locale } = useLocale()

  const [contacts, setContacts] = useState<ContactItem[] | null>(null)
  const [contactsError, setContactsError] = useState<string | null>(null)
  const [teacherId, setTeacherId] = useState<string>("")
  const [studentId, setStudentId] = useState<string>("none")
  const [preferredAt, setPreferredAt] = useState("")
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)

  // Load teacher contacts each time the dialog opens.
  useEffect(() => {
    if (!open) {
      setTeacherId("")
      setStudentId(defaultStudentId ?? "none")
      setPreferredAt("")
      setReason("")
      setSaving(false)
      return
    }
    setStudentId(defaultStudentId ?? "none")
    let alive = true
    setContacts(null)
    setContactsError(null)
    loadJson<{ items?: ContactItem[] } | ContactItem[]>("/api/v1/messages/contacts")
      .then((data) => {
        if (!alive) return
        const items = (Array.isArray(data) ? data : (data?.items ?? [])).filter((c) => c?.role === "TEACHER")
        setContacts(items)
      })
      .catch((e: unknown) => {
        if (alive) setContactsError(e instanceof Error ? e.message : t.common.errorGeneric)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultStudentId])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // reason is required by the API (min 1) — mirror that client-side.
    if (!teacherId || !preferredAt || !reason.trim()) return
    setSaving(true)
    try {
      const iso = new Date(preferredAt).toISOString()
      await apiRequest("/api/v1/appointments", {
        method: "POST",
        body: JSON.stringify({
          teacherId,
          studentId: studentId !== "none" ? studentId : undefined,
          preferredAt: iso,
          reason: reason.trim(),
        }),
      })
      toast.success(t.appointments.requestSent)
      onOpenChange(false)
      onSent?.()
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
          <DialogTitle>{t.appointments.requestMeeting}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          {contextLabel && (
            <div className="bg-muted rounded-md px-3 py-2 text-sm">
              <span className="text-muted-foreground">{t.appointments.childContext}: </span>
              <span className="font-medium">{contextLabel}</span>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="apt-teacher">{t.appointments.teacher}</Label>
            {contactsError ? (
              <p className="text-destructive text-xs">{contactsError}</p>
            ) : (
              <Select value={teacherId} onValueChange={setTeacherId}>
                <SelectTrigger id="apt-teacher" className="w-full">
                  <SelectValue placeholder={contacts ? t.messages.chooseRecipient : t.common.loading} />
                </SelectTrigger>
                <SelectContent>
                  {(contacts ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name ?? c.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {allChildren && allChildren.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="apt-child">
                {t.appointments.childContext} <span className="text-muted-foreground text-xs">({t.common.optional})</span>
              </Label>
              <Select value={studentId} onValueChange={setStudentId}>
                <SelectTrigger id="apt-child" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t.common.none}</SelectItem>
                  {allChildren.map((c) => (
                    <SelectItem key={c.studentId} value={c.studentId}>
                      {childName(c, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="apt-time">{t.appointments.preferredTime}</Label>
            <Input
              id="apt-time"
              type="datetime-local"
              required
              dir="ltr"
              value={preferredAt}
              onChange={(e) => setPreferredAt(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="apt-reason">{t.appointments.reason}</Label>
            <Textarea
              id="apt-reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
            {!reason.trim() && <p className="text-destructive text-xs">{t.common.required}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={saving || !teacherId || !preferredAt || !reason.trim()}>
              {saving ? t.common.saving : t.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Appointments tab: my meeting requests with status badges; when the teacher
 * proposed a new time (RESCHEDULED) the parent can approve or decline.
 */
export function ParentAppointments({
  defaultStudentId,
  allChildren,
}: {
  defaultStudentId: string | null
  allChildren: ChildSummary[]
}) {
  const t = useT()
  const { locale } = useLocale()

  const appointments = usePortalResource<AppointmentItem[]>(async () =>
    listOf<AppointmentItem>(await loadJson("/api/v1/appointments"))
  )
  const appointmentItems = appointments.data ?? []

  const [dialogOpen, setDialogOpen] = useState(false)
  const [actingId, setActingId] = useState<string | null>(null)

  async function respond(id: string, status: "APPROVED" | "DECLINED") {
    setActingId(id)
    try {
      await apiRequest(`/api/v1/appointments/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      })
      toast.success(t.common.saved)
      appointments.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setActingId(null)
    }
  }

  return (
    <div className="space-y-4" data-testid="parent-appointments">
      <PortalSection
        title={t.appointments.myRequests}
        action={
          <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)}>
            <CalendarPlus className="size-3.5" /> {t.appointments.requestMeeting}
          </Button>
        }
      >
        {appointments.loading ? (
          <PortalLoading rows={3} />
        ) : appointments.error ? (
          <PortalError message={appointments.error} onRetry={appointments.refetch} />
        ) : appointmentItems.length === 0 ? (
          <PortalEmpty title={t.appointments.noAppointments} />
        ) : (
          <div className="space-y-2">
            {appointmentItems.map((a, i) => {
              const status = appointmentStatusInfo(t, a.status)
              const rescheduled = (a.status ?? "").toUpperCase() === "RESCHEDULED"
              const canRespond = rescheduled
              return (
                <div key={a.id ?? i} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium">{teacherNameOf(a, locale)}</div>
                    <div className="flex items-center gap-2">
                      {a.createdAt && (
                        <span className="text-muted-foreground text-xs" dir="ltr">
                          {formatDateTime(a.createdAt, locale)}
                        </span>
                      )}
                      <Badge variant={status.variant === "default" ? "secondary" : status.variant}>{status.label}</Badge>
                    </div>
                  </div>
                  <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span>
                      {t.appointments.preferredTime}: <span dir="ltr">{formatDateTime(a.preferredAt, locale)}</span>
                    </span>
                    {a.student && (
                      <span>
                        {t.appointments.childContext}:{" "}
                        {(locale === "ar" ? a.student.fullNameAr ?? a.student.fullName : a.student.fullName) ?? "—"}
                      </span>
                    )}
                  </div>
                  {a.reason && <div className="text-muted-foreground mt-1.5 text-sm">{a.reason}</div>}
                  {rescheduled && (
                    <div className="bg-sky-600/10 mt-2 rounded-md border border-sky-600/30 px-2.5 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <Badge variant="info">{t.appointments.proposedTime}</Badge>
                        <span className="font-medium" dir="ltr">
                          {formatDateTime(a.proposedAt, locale)}
                        </span>
                      </div>
                      {a.responseNote && (
                        <div className="text-muted-foreground mt-1">
                          {t.appointments.responseNote}: {a.responseNote}
                        </div>
                      )}
                    </div>
                  )}
                  {canRespond && a.id && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={actingId === a.id} onClick={() => respond(a.id!, "APPROVED")}>
                        <Check className="size-3.5" /> {t.appointments.approve}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive"
                        disabled={actingId === a.id}
                        onClick={() => respond(a.id!, "DECLINED")}
                      >
                        <X className="size-3.5" /> {t.appointments.decline}
                      </Button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </PortalSection>

      <AppointmentRequestDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        defaultStudentId={defaultStudentId}
        allChildren={allChildren}
        onSent={appointments.refetch}
      />
    </div>
  )
}
