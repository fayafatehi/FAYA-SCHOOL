"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Bus, LogOut, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useT, useLocale } from "@/components/app/locale-provider"
import { SignaturePad } from "@/components/app/signature-pad"
import { buildSignBody, isFinalRefusal, type DriverSignSelection } from "@/lib/driver-sign"

// FUT-10 batch 3: the driver console — the screen the bus tablet opens.
// The vehicle's driver key (issued on the transport page) is the credential:
// it stays in this browser's localStorage and authenticates every call,
// exactly like the GPS tracker. No school account is needed on the bus.
//
// L4.1: the handover dialog shows the child's PICKUP LIST from the server's
// manifest (nobody preselected — the driver must choose), with "Somebody
// else, the school allowed it by phone" below, which asks for the typed
// name and the staff member from the server's own list. The body sends
// driverKey (the server's field name) and capturedAt — the RECORD time,
// which a queued record keeps forever (the send time is never shown).

const LS_KEY = "faya.driver.driverKey"
// K5.10: records that could not be sent stay on the tablet until they go
// through — never lost with the signal.
const LS_QUEUE = "faya.driver.pendingRecords"
const LS_REFUSED = "faya.driver.refusedRecords"

interface PendingRecord {
  studentId: string
  studentName: string
  studentNameAr: string | null
  direction: "PICKUP" | "DROPOFF"
  signedByName: string
  stopName: string | null
  signatureData: string
  /** The RECORD time (when the child was handed over), not the send time. */
  capturedAt: string
  pickupPersonId?: string
  allowedByPhone?: boolean
  allowedByStaffId?: string
}

/** A record the server refused for good. It is no longer sent; the driver
 *  sees why until they have read it. */
interface RefusedRecord {
  studentName: string
  studentNameAr: string | null
  direction: "PICKUP" | "DROPOFF"
  capturedAt: string
  reason: string
}

interface DeviceManifest {
  vehicle: { plateNo: string; model: string | null; driverName: string | null; driverPhone: string | null }
  phoneStaff: { id: string; fullName: string; fullNameAr: string | null }[]
  routes: {
    id: string
    name: string
    stops: string[]
    students: { id: string; fullName: string; fullNameAr: string | null; stopName: string | null; pickupList: { pickupPersonId: string; name: string }[] }[]
  }[]
  handovers: { id: string; studentName: string; studentNameAr?: string | null; direction: "PICKUP" | "DROPOFF"; stopName: string | null; signedByName: string; capturedAt: string }[]
}

// Plain fetch, NOT apiRequest: the shared client redirects every 401 to
// /login, which is meaningless on a public device page — a refused key must
// just show an error here.
async function devicePost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; error?: { message?: string } } | null
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error?.message ?? "Request failed")
  }
  return json.data as T
}

/** The status code of a refusal. 403, 409 and 422 (isFinalRefusal) would fail
 *  again the same way, so the record leaves the queue and the reason is
 *  shown. Everything else, an expired key or a busy server too, stays. */
async function postStatus(path: string, body: unknown): Promise<{ ok: boolean; status: number; message: string | null }> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message?: string } } | null
    return { ok: res.ok && json?.ok === true, status: res.status, message: json?.error?.message ?? null }
  } catch {
    return { ok: false, status: 0, message: null }
  }
}

export function DriverConsole() {
  const t = useT()
  const { locale } = useLocale()
  const dp = t.driverConsole
  const pick = (en: string, ar: string | null | undefined) => (locale === "ar" && ar ? ar : en)
  const [ready, setReady] = useState(false)
  const [deviceKey, setDeviceKey] = useState<string | null>(null)
  const [keyInput, setKeyInput] = useState("")
  const [manifest, setManifest] = useState<DeviceManifest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [signing, setSigning] = useState<{ studentId: string; studentName: string; studentNameAr: string | null; direction: "PICKUP" | "DROPOFF"; stopName: string | null; pickupList: { pickupPersonId: string; name: string }[] } | null>(null)
  // L4.1: nobody preselected — "" means "not chosen yet".
  const [chosenPerson, setChosenPerson] = useState("")
  const [byPhone, setByPhone] = useState(false)
  const [guardianName, setGuardianName] = useState("")
  const [staffId, setStaffId] = useState("")
  const [signatureData, setSignatureData] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState<PendingRecord[]>([])
  const [refused, setRefused] = useState<RefusedRecord[]>([])

  useEffect(() => {
    const stored = window.localStorage.getItem(LS_KEY)
    if (stored) setDeviceKey(stored)
    try {
      setPending(JSON.parse(window.localStorage.getItem(LS_QUEUE) ?? "[]") as PendingRecord[])
    } catch {
      setPending([])
    }
    try {
      setRefused(JSON.parse(window.localStorage.getItem(LS_REFUSED) ?? "[]") as RefusedRecord[])
    } catch {
      setRefused([])
    }
    setReady(true)
  }, [])

  const persistQueue = (rows: PendingRecord[]) => {
    setPending(rows)
    window.localStorage.setItem(LS_QUEUE, JSON.stringify(rows))
  }

  const persistRefused = (rows: RefusedRecord[]) => {
    setRefused(rows)
    window.localStorage.setItem(LS_REFUSED, JSON.stringify(rows))
  }

  const enqueue = (row: PendingRecord) => persistQueue([...pending, row])

  // L4.1: resend sends the SAME body the dialog builds (driverKey,
  // capturedAt, the person or the phone authorization). A permanent refusal
  // (409/403/422) leaves the queue and its reason is shown next to the
  // record — retrying could never succeed. Network failures and 429 stay.
  const resendPending = useCallback(async () => {
    if (!deviceKey || pending.length === 0) return
    const remaining: PendingRecord[] = []
    const turnedDown: RefusedRecord[] = []
    let sent = 0
    for (const row of pending) {
      const res = await postStatus("/api/v1/transport/sign", buildSignBody(deviceKey, {
        studentId: row.studentId,
        direction: row.direction,
        signedByName: row.signedByName,
        stopName: row.stopName,
        signatureData: row.signatureData,
        capturedAt: row.capturedAt,
        pickupPersonId: row.pickupPersonId,
        allowedByPhone: row.allowedByPhone,
        allowedByStaffId: row.allowedByStaffId,
      }))
      if (res.ok) {
        sent += 1
      } else if (isFinalRefusal(res.status)) {
        turnedDown.push({ studentName: row.studentName, studentNameAr: row.studentNameAr, direction: row.direction, capturedAt: row.capturedAt, reason: res.message ?? dp.refusedNoReason })
      } else {
        remaining.push(row)
      }
    }
    persistQueue(remaining)
    if (turnedDown.length > 0) persistRefused([...refused, ...turnedDown])
    if (sent > 0) {
      toast.success(dp.sentToast.replace("{n}", String(sent)))
      const m = await devicePost<DeviceManifest>("/api/v1/transport/device/manifest", { deviceKey }).catch(() => null)
      if (m) setManifest(m)
    }
  }, [pending, refused, deviceKey, dp])

  // Auto-resend when the console comes back online.
  useEffect(() => {
    const onOnline = () => void resendPending()
    window.addEventListener("online", onOnline)
    return () => window.removeEventListener("online", onOnline)
  }, [resendPending])

  const fetchManifest = useCallback(async (key: string) => {
    setBusy(true)
    try {
      setManifest(await devicePost<DeviceManifest>("/api/v1/transport/device/manifest", { deviceKey: key }))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
      setManifest(null)
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (deviceKey) void fetchManifest(deviceKey)
  }, [deviceKey, fetchManifest])

  const connect = async () => {
    setError(null)
    setBusy(true)
    try {
      const m = await devicePost<DeviceManifest>("/api/v1/transport/device/manifest", { deviceKey: keyInput.trim() })
      window.localStorage.setItem(LS_KEY, keyInput.trim())
      setDeviceKey(keyInput.trim())
      setManifest(m)
      setKeyInput("")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const disconnect = () => {
    window.localStorage.removeItem(LS_KEY)
    setDeviceKey(null)
    setManifest(null)
    setError(null)
  }

  const openSign = (student: { id: string; fullName: string; fullNameAr: string | null; stopName: string | null; pickupList: { pickupPersonId: string; name: string }[] }, direction: "PICKUP" | "DROPOFF") => {
    setSigning({ studentId: student.id, studentName: student.fullName, studentNameAr: student.fullNameAr, direction, stopName: student.stopName, pickupList: student.pickupList })
    setChosenPerson("")
    setByPhone(false)
    setGuardianName("")
    setStaffId("")
    setSignatureData(null)
    setError(null)
  }

  const saveSignature = async () => {
    if (!signing || !deviceKey || !signatureData) return
    if (!byPhone && !chosenPerson) return
    if (byPhone && (guardianName.trim().length < 2 || !staffId)) return
    setSaving(true)
    const capturedAt = new Date().toISOString()
    const selection: DriverSignSelection = {
      studentId: signing.studentId,
      direction: signing.direction,
      // The name of the person who signs: the one chosen from the list, or
      // the one typed. Never the child's.
      signedByName: byPhone ? guardianName.trim() : (signing.pickupList.find((p) => p.pickupPersonId === chosenPerson)?.name ?? ""),
      stopName: signing.stopName,
      signatureData,
      capturedAt,
      pickupPersonId: byPhone ? undefined : chosenPerson,
      allowedByPhone: byPhone || undefined,
      allowedByStaffId: byPhone ? staffId : undefined,
    }
    try {
      // L4.1: the body is built by ONE shared function — the tests post
      // exactly what this screen posts.
      await devicePost("/api/v1/transport/sign", buildSignBody(deviceKey, selection))
      toast.success(dp.savedToast)
      setSigning(null)
      await fetchManifest(deviceKey)
    } catch (e) {
      // K5.10: no signal is not data loss — the record stays on the tablet
      // and goes out when the connection returns.
      const message = (e as Error).message
      if (message === "Failed to fetch" || !navigator.onLine) {
        enqueue({
          studentId: signing.studentId,
          studentName: signing.studentName,
          studentNameAr: signing.studentNameAr,
          direction: signing.direction,
          signedByName: selection.signedByName,
          stopName: signing.stopName,
          signatureData: signatureData,
          capturedAt,
          pickupPersonId: selection.pickupPersonId,
          allowedByPhone: selection.allowedByPhone,
          allowedByStaffId: selection.allowedByStaffId,
        })
        toast.success(dp.queuedToast)
        setSigning(null)
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  if (!ready) return null

  // The connect screen: paste the key the school issued.
  if (!deviceKey) {
    return (
      <div className="mx-auto max-w-md py-8" data-testid="driver-connect">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bus className="size-5" />
              {dp.title}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-muted-foreground text-sm">{dp.connectHint}</p>
            <div className="grid gap-1.5">
              <Label htmlFor="driver-key">{dp.keyLabel}</Label>
              <Input
                id="driver-key"
                type="password"
                dir="ltr"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && keyInput.trim().length >= 16 && void connect()}
                data-testid="driver-key-input"
              />
            </div>
            {error && <p className="text-destructive text-sm" data-testid="driver-error">{error}</p>}
            <Button onClick={() => void connect()} disabled={keyInput.trim().length < 16 || busy} data-testid="driver-connect-btn">
              {dp.connect}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const m = manifest

  return (
    <div className="space-y-5" data-testid="driver-console">
      {pending.length > 0 && (
        <div className="text-warning rounded-lg border border-warning/50 bg-warning-soft px-3 py-2 text-sm space-y-1" data-testid="driver-pending">
          <p>{dp.pendingNote.replace("{n}", String(pending.length))}</p>
        </div>
      )}
      {refused.length > 0 && (
        <div className="text-destructive space-y-1 rounded-lg border border-destructive/50 px-3 py-2 text-sm" data-testid="driver-refused">
          <p>{dp.refusedNote}</p>
          {refused.map((row, i) => (
            <p key={i} className="text-xs" data-testid="driver-refused-row">
              {pick(row.studentName, row.studentNameAr)} · {row.direction === "PICKUP" ? dp.pickupShort : dp.dropoffShort} · <span dir="ltr">{new Date(row.capturedAt).toLocaleTimeString()}</span>: <span dir="auto">{row.reason}</span>
            </p>
          ))}
          <Button size="sm" variant="outline" onClick={() => persistRefused([])} data-testid="driver-refused-read">
            {dp.refusedRead}
          </Button>
        </div>
      )}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 px-4 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Bus className="size-5" />
              <span dir="ltr">{m?.vehicle.plateNo ?? "…"}</span>
              {m?.vehicle.model && <span className="text-muted-foreground text-sm font-normal">{m.vehicle.model}</span>}
            </h2>
            {m?.vehicle.driverName && <p className="text-muted-foreground text-xs">{dp.driverLabel}: {m.vehicle.driverName}</p>}
          </div>
          <div className="flex gap-1.5">
            {pending.length > 0 && (
              <Button size="sm" variant="secondary" onClick={() => void resendPending()} data-testid="driver-resend" disabled={busy}>
                {dp.resend} ({pending.length})
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => deviceKey && void fetchManifest(deviceKey)} disabled={busy} data-testid="driver-refresh">
              <RefreshCw className="size-4" />
              {dp.refresh}
            </Button>
            <Button size="sm" variant="outline" onClick={disconnect} data-testid="driver-disconnect">
              <LogOut className="size-4" />
              {dp.disconnect}
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && <p className="text-destructive text-sm" data-testid="driver-error">{error}</p>}
      {busy && !m && <p className="text-muted-foreground text-sm">{dp.loading}</p>}

      {m?.routes.map((route) => (
        <Card key={route.id}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{route.name}</CardTitle>
            {route.stops.length > 0 && <p className="text-muted-foreground text-xs">{route.stops.join(" · ")}</p>}
          </CardHeader>
          <CardContent className="space-y-2">
            {route.students.length === 0 && <p className="text-muted-foreground text-sm">{dp.noStudents}</p>}
            {route.students.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-0 last:pb-0" data-testid="driver-student">
                <div className="min-w-0 text-sm">
                  {pick(s.fullName, s.fullNameAr)}
                  {s.stopName && <span className="text-muted-foreground"> · {s.stopName}</span>}
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => openSign(s, "PICKUP")} data-testid="driver-pickup">
                    {dp.pickup}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openSign(s, "DROPOFF")} data-testid="driver-dropoff">
                    {dp.dropoff}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{dp.recentTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          {m && m.handovers.length === 0 && <p className="text-muted-foreground text-sm">{dp.noHandovers}</p>}
          {m && m.handovers.length > 0 && (
            <div className="space-y-1.5" data-testid="driver-handovers">
              {m.handovers.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant={h.direction === "PICKUP" ? "default" : "secondary"}>{h.direction === "PICKUP" ? dp.pickupShort : dp.dropoffShort}</Badge>
                  <span className="font-medium">{pick(h.studentName, h.studentNameAr)}</span>
                  <span className="text-muted-foreground">{dp.signedBy}: {h.signedByName}</span>
                  {/* L4.1: the RECORD time, never the send time. */}
                  <span className="text-muted-foreground" dir="ltr">{new Date(h.capturedAt).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!signing} onOpenChange={(o) => !o && setSigning(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{dp.dialogTitle}</DialogTitle>
          </DialogHeader>
          {signing && (
            <div className="grid gap-3">
              <div className="text-sm">
                <span className="font-medium">{pick(signing.studentName, signing.studentNameAr)}</span>
                <Badge variant={signing.direction === "PICKUP" ? "default" : "secondary"} className="ms-2">
                  {signing.direction === "PICKUP" ? dp.pickupShort : dp.dropoffShort}
                </Badge>
                {signing.stopName && <span className="text-muted-foreground"> · {signing.stopName}</span>}
              </div>
              {/* L4.1: the child's pickup list, from the server's manifest —
                  nobody preselected; the driver must choose. */}
              <div className="grid gap-1.5" data-testid="driver-pickup-list">
                <Label>{dp.pickupListLabel}</Label>
                {signing.pickupList.length === 0 && <p className="text-muted-foreground text-sm">{dp.pickupListEmpty}</p>}
                {signing.pickupList.map((p) => (
                  <label key={p.pickupPersonId} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="pickup-person"
                      value={p.pickupPersonId}
                      checked={!byPhone && chosenPerson === p.pickupPersonId}
                      onChange={() => {
                        setByPhone(false)
                        setChosenPerson(p.pickupPersonId)
                      }}
                      disabled={saving}
                    />
                    {p.name}
                  </label>
                ))}
                {/* Below the list: somebody else, allowed by phone. */}
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="pickup-person"
                    value="phone"
                    checked={byPhone}
                    onChange={() => {
                      setByPhone(true)
                      setChosenPerson("")
                    }}
                    disabled={saving}
                    data-testid="driver-by-phone"
                  />
                  {dp.byPhoneLabel}
                </label>
                {byPhone && (
                  <div className="grid gap-2 border-t pt-2" data-testid="driver-by-phone-fields">
                    <div className="grid gap-1.5">
                      <Label htmlFor="guardian-name">{dp.guardianName}</Label>
                      <Input
                        id="guardian-name"
                        value={guardianName}
                        onChange={(e) => setGuardianName(e.target.value)}
                        placeholder={dp.guardianNamePlaceholder}
                        data-testid="guardian-name-input"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="phone-staff">{dp.staffLabel}</Label>
                      <select
                        id="phone-staff"
                        value={staffId}
                        onChange={(e) => setStaffId(e.target.value)}
                        className="border-input bg-background flex h-9 w-full rounded-md border px-2 text-sm"
                        data-testid="phone-staff-select"
                      >
                        <option value="">{dp.staffPickPlaceholder}</option>
                        {(m?.phoneStaff ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {pick(s.fullName, s.fullNameAr)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
              <div className="grid gap-1.5">
                <Label>{dp.padHint}</Label>
                <SignaturePad onChange={setSignatureData} />
              </div>
              {error && <p className="text-destructive text-sm">{error}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSigning(null)}>{t.common.cancel}</Button>
            <Button
              onClick={() => void saveSignature()}
              disabled={!signatureData || saving || (byPhone ? guardianName.trim().length < 2 || !staffId : !chosenPerson)}
              data-testid="driver-sign-save"
            >
              {dp.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
