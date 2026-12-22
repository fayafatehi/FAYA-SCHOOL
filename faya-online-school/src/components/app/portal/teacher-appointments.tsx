"use client"

import { useState } from "react"
import { CalendarClock, CheckCircle2, Clock3, XCircle } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { PortalEmpty, PortalError, PortalLoading, PortalSection, usePortalResource, loadJson } from "@/components/app/portal/portal-shell"
import {
  appointmentStatusKey,
  appointmentStatusVariant,
  listOf,
  personName,
  toDateTimeLocal,
  toIsoLocal,
  type AppointmentItem,
} from "@/components/app/portal/teacher-shared"
import { useT, useLocale } from "@/components/app/locale-provider"
import { apiRequest } from "@/components/app/api-client"
import { formatDateTime } from "@/lib/utils"

/**
 * Incoming parent meeting requests for the teacher.
 * Rendered compact (pending only) on the overview and full on its own block.
 */
export function TeacherAppointments({ compact = false }: { compact?: boolean }) {
  const t = useT()
  const a = t.appointments
  const tp = t.teacherPortal
  const { locale } = useLocale()

  const res = usePortalResource<AppointmentItem[] | { items: AppointmentItem[] }>(() => loadJson("/api/v1/appointments"))
  const items = listOf(res.data)
  const pending = items.filter((x) => x.status === "PENDING")
  const rows = compact ? pending.slice(0, 4) : items

  const [actingId, setActingId] = useState<string | null>(null)
  const [resched, setResched] = useState<AppointmentItem | null>(null)
  const [proposedAt, setProposedAt] = useState("")
  const [responseNote, setResponseNote] = useState("")
  const [saving, setSaving] = useState(false)

  async function decide(item: AppointmentItem, status: "APPROVED" | "DECLINED" | "COMPLETED") {
    setActingId(item.id)
    try {
      await apiRequest(`/api/v1/appointments/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      })
      toast.success(t.common.saved)
      res.refetch()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setActingId(null)
    }
  }

  function openReschedule(item: AppointmentItem) {
    setResched(item)
    setProposedAt(toDateTimeLocal(item.proposedAt) || toDateTimeLocal(new Date().toISOString()))
    setResponseNote(item.responseNote ?? "")
  }

  async function saveReschedule(e: React.FormEvent) {
    e.preventDefault()
    if (!resched) return
    setSaving(true)
    try {
      await apiRequest(`/api/v1/appointments/${resched.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "RESCHEDULED", proposedAt: toIsoLocal(proposedAt), responseNote }),
      })
      toast.success(t.common.saved)
      setResched(null)
      res.refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  const title = compact ? tp.pendingAppointments : a.incomingRequests
  const countBadge = (
    <Badge variant={pending.length > 0 ? "warning" : "secondary"}>
      {compact ? pending.length : `${pending.length}/${items.length}`}
    </Badge>
  )

  return (
    <PortalSection title={title} action={countBadge}>
      {res.loading ? (
        <PortalLoading />
      ) : res.error ? (
        <PortalError message={res.error} onRetry={res.refetch} />
      ) : rows.length === 0 ? (
        <PortalEmpty title={a.noAppointments} />
      ) : (
        <div className="space-y-2">
          {rows.map((r) => {
            const statusKey = appointmentStatusKey(r.status)
            const label = a[statusKey as keyof typeof a] as string
            const busy = actingId === r.id
            return (
              <div key={r.id} className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{personName(r.parent, locale)}</span>
                    <Badge variant={appointmentStatusVariant(r.status)}>{label}</Badge>
                    {r.student ? (
                      <span className="text-muted-foreground truncate text-xs">
                        {a.childContext}: {personName(r.student, locale)}
                      </span>
                    ) : null}
                  </div>
                  {r.reason ? <p className="text-muted-foreground mt-1 text-xs">{r.reason}</p> : null}
                  <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    {r.preferredAt ? (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="size-3" />
                        {a.preferredTime}: <span dir="ltr">{formatDateTime(r.preferredAt, locale)}</span>
                      </span>
                    ) : null}
                    {r.proposedAt ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="size-3" />
                        {a.proposedTime}: <span dir="ltr">{formatDateTime(r.proposedAt, locale)}</span>
                      </span>
                    ) : null}
                  </div>
                  {r.responseNote ? <p className="text-muted-foreground mt-1 text-xs italic">{r.responseNote}</p> : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {(r.status === "PENDING" || r.status === "RESCHEDULED") && (
                    <>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "APPROVED")}>
                        <CheckCircle2 className="size-3.5 text-emerald-600" /> {a.approve}
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "DECLINED")}>
                        <XCircle className="text-destructive size-3.5" /> {a.decline}
                      </Button>
                      {r.status === "PENDING" && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => openReschedule(r)}>
                          {a.proposeNewTime}
                        </Button>
                      )}
                    </>
                  )}
                  {r.status === "APPROVED" && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "COMPLETED")}>
                      {a.complete}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Dialog open={resched !== null} onOpenChange={(o) => !o && setResched(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{a.proposeNewTime}</DialogTitle>
          </DialogHeader>
          <form onSubmit={saveReschedule} className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="appointment-proposed-at">{a.proposedTime}</Label>
              <Input
                id="appointment-proposed-at"
                type="datetime-local"
                dir="ltr"
                required
                value={proposedAt}
                onChange={(e) => setProposedAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="appointment-response-note">{a.responseNote}</Label>
              <Textarea
                id="appointment-response-note"
                rows={2}
                value={responseNote}
                onChange={(e) => setResponseNote(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setResched(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : a.saveResponse}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PortalSection>
  )
}
