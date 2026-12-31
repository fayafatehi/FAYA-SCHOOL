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
import { useT } from "@/components/app/locale-provider"
import { SignaturePad } from "@/components/app/signature-pad"

// FUT-10 batch 3: the driver console — the screen the bus tablet opens.
// The vehicle's device key (issued on the transport page) is the credential:
// it stays in this browser's localStorage and authenticates every call,
// exactly like the GPS tracker. No school account is needed on the bus.

const LS_KEY = "faya.driver.deviceKey"
// K5.10: records that could not be sent stay on the tablet until they go
// through — never lost with the signal.
const LS_QUEUE = "faya.driver.pendingRecords"

interface PendingRecord {
  studentId: string
  studentName: string
  direction: "PICKUP" | "DROPOFF"
  signedByName: string
  stopName: string | null
  signatureData: string
  failedAt: string
}

interface DeviceManifest {
  vehicle: { plateNo: string; model: string | null; driverName: string | null; driverPhone: string | null }
  routes: { id: string; name: string; stops: string[]; students: { id: string; fullName: string; stopName: string | null }[] }[]
  handovers: { id: string; studentName: string; direction: "PICKUP" | "DROPOFF"; stopName: string | null; signedByName: string; capturedAt: string }[]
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

export function DriverConsole() {
  const t = useT()
  const dp = t.driverConsole
  const [ready, setReady] = useState(false)
  const [deviceKey, setDeviceKey] = useState<string | null>(null)
  const [keyInput, setKeyInput] = useState("")
  const [manifest, setManifest] = useState<DeviceManifest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [signing, setSigning] = useState<{ studentId: string; studentName: string; direction: "PICKUP" | "DROPOFF"; stopName: string | null } | null>(null)
  const [guardianName, setGuardianName] = useState("")
  const [signatureData, setSignatureData] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState<PendingRecord[]>([])

  useEffect(() => {
    const stored = window.localStorage.getItem(LS_KEY)
    if (stored) setDeviceKey(stored)
    try {
      setPending(JSON.parse(window.localStorage.getItem(LS_QUEUE) ?? "[]") as PendingRecord[])
    } catch {
      setPending([])
    }
    setReady(true)
  }, [])

  const persistQueue = (rows: PendingRecord[]) => {
    setPending(rows)
    window.localStorage.setItem(LS_QUEUE, JSON.stringify(rows))
  }

  const enqueue = (row: PendingRecord) => persistQueue([...pending, row])

  // Resend: everything waiting goes through again; whatever still fails
  // stays in the queue.
  const resendPending = useCallback(async () => {
    if (!deviceKey || pending.length === 0) return
    const remaining: PendingRecord[] = []
    for (const row of pending) {
      try {
        const res = await fetch("/api/v1/transport/sign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            driverKey: deviceKey,
            studentId: row.studentId,
            direction: row.direction,
            signedByName: row.signedByName,
            stopName: row.stopName ?? undefined,
            signatureData: row.signatureData,
          }),
        })
        const json = await res.json().catch(() => null)
        if (!res.ok || !json?.ok) remaining.push(row)
      } catch {
        remaining.push(row)
      }
    }
    persistQueue(remaining)
    if (pending.length > remaining.length) {
      toast.success(`${pending.length - remaining.length} sent`)
      const m = await devicePost<DeviceManifest>("/api/v1/transport/device/manifest", { deviceKey }).catch(() => null)
      if (m) setManifest(m)
    }
  }, [pending, deviceKey])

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

  const openSign = (student: { id: string; fullName: string; stopName: string | null }, direction: "PICKUP" | "DROPOFF") => {
    setSigning({ studentId: student.id, studentName: student.fullName, direction, stopName: student.stopName })
    setGuardianName("")
    setSignatureData(null)
    setError(null)
  }

  const saveSignature = async () => {
    if (!signing || !deviceKey || !signatureData) return
    setSaving(true)
    try {
      await devicePost("/api/v1/transport/sign", {
        deviceKey,
        studentId: signing.studentId,
        direction: signing.direction,
        signedByName: guardianName.trim(),
        stopName: signing.stopName ?? undefined,
        signatureData,
      })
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
          direction: signing.direction,
          signedByName: guardianName.trim(),
          stopName: signing.stopName,
          signatureData: signatureData,
          failedAt: new Date().toISOString(),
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
        <p className="text-warning rounded-lg border border-warning/50 bg-warning-soft px-3 py-2 text-sm" data-testid="driver-pending">
          {dp.pendingNote.replace("{n}", String(pending.length))}
        </p>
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
                  {s.fullName}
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
                  <span className="font-medium">{h.studentName}</span>
                  <span className="text-muted-foreground">{dp.signedBy}: {h.signedByName}</span>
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
                <span className="font-medium">{signing.studentName}</span>
                <Badge variant={signing.direction === "PICKUP" ? "default" : "secondary"} className="ms-2">
                  {signing.direction === "PICKUP" ? dp.pickupShort : dp.dropoffShort}
                </Badge>
                {signing.stopName && <span className="text-muted-foreground"> · {signing.stopName}</span>}
              </div>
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
                <Label>{dp.padHint}</Label>
                <SignaturePad onChange={setSignatureData} />
              </div>
              {error && <p className="text-destructive text-sm">{error}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSigning(null)}>{t.common.cancel}</Button>
            <Button onClick={() => void saveSignature()} disabled={!signatureData || guardianName.trim().length < 2 || saving} data-testid="driver-sign-save">
              {dp.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
