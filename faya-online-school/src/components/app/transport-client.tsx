"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Bus, Route, Users } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { parseStops, routeUtilization } from "@/lib/transport"

interface VehicleItem {
  id: string
  plateNo: string
  model: string | null
  capacity: number
  driverName: string | null
  driverPhone: string | null
  isActive: boolean
  routeCount: number
}

interface RouteItem {
  id: string
  name: string
  nameAr: string | null
  stops: string | null
  vehicleId: string | null
  vehicle: { id: string; plateNo: string; model: string | null; capacity: number } | null
  assignedCount: number
}

interface AssignmentItem {
  id: string
  studentId: string
  routeId: string
  stopName: string | null
  feeAmount: number
  student: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }
  route: { id: string; name: string; nameAr: string | null; vehiclePlate: string | null }
}

interface StudentOption {
  id: string
  fullName: string
  fullNameAr: string | null
  studentNo: string
}

interface SummaryData {
  vehicles: number
  routes: { id: string; utilization: number; capacity: number; assigned: number }[]
  studentsAssigned: number
  totalFeeMonthly: number
}

/** Bilingual display name: Arabic variant when the UI runs in Arabic. */
function pick(locale: string, name: string, nameAr: string | null | undefined): string {
  return locale === "ar" && nameAr ? nameAr : name
}

function utilizationBadge(u: number) {
  const label = `${u}%`
  if (u >= 90) return <Badge variant="destructive">{label}</Badge>
  if (u >= 70) return <Badge variant="warning">{label}</Badge>
  return <Badge variant="success">{label}</Badge>
}

/** Phase 7 admin: transport fleet, routes and student assignments. */
export function TransportClient({ canManage }: { canManage: boolean }) {
  const t = useT()
  const tr = t.transport
  const { locale } = useLocale()
  const confirm = useConfirm()

  const [vehicles, setVehicles] = useState<VehicleItem[]>([])
  const [routes, setRoutes] = useState<RouteItem[]>([])
  const [assignments, setAssignments] = useState<AssignmentItem[]>([])
  const [summary, setSummary] = useState<SummaryData | null>(null)
  const [loading, setLoading] = useState(true)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [v, r, a, s] = await Promise.all([
        apiRequest<{ items: VehicleItem[] }>("/api/v1/transport/vehicles"),
        apiRequest<{ items: RouteItem[] }>("/api/v1/transport/routes"),
        apiRequest<{ items: AssignmentItem[] }>("/api/v1/transport/assignments"),
        apiRequest<SummaryData>("/api/v1/transport/summary"),
      ])
      setVehicles(v.items)
      setRoutes(r.items)
      setAssignments(a.items)
      setSummary(s)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  return (
    <div className="space-y-6" data-testid="transport-admin">
      <PageHeader title={tr.title} subtitle={tr.description} />
      <Tabs defaultValue="vehicles">
        <TabsList className="flex-wrap">
          <TabsTrigger value="vehicles"><Bus className="size-4" /> {tr.tabVehicles}</TabsTrigger>
          <TabsTrigger value="routes"><Route className="size-4" /> {tr.tabRoutes}</TabsTrigger>
          <TabsTrigger value="assignments"><Users className="size-4" /> {tr.tabAssignments}</TabsTrigger>
        </TabsList>

        <TabsContent value="vehicles">
          <VehiclesTab vehicles={vehicles} loading={loading} reload={loadAll} canManage={canManage} confirm={confirm} />
        </TabsContent>

        <TabsContent value="routes">
          <RoutesTab
            routes={routes}
            vehicles={vehicles}
            loading={loading}
            reload={loadAll}
            canManage={canManage}
            locale={locale}
            confirm={confirm}
          />
        </TabsContent>

        <TabsContent value="assignments">
          <AssignmentsTab
            assignments={assignments}
            routes={routes}
            summary={summary}
            loading={loading}
            reload={loadAll}
            canManage={canManage}
            locale={locale}
            confirm={confirm}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------------

function VehiclesTab({
  vehicles,
  loading,
  reload,
  canManage,
  confirm,
}: {
  vehicles: VehicleItem[]
  loading: boolean
  reload: () => Promise<void>
  canManage: boolean
  confirm: ReturnType<typeof useConfirm>
}) {
  const t = useT()
  const tr = t.transport
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; vehicle?: VehicleItem } | null>(null)
  const [form, setForm] = useState({ plateNo: "", model: "", capacity: 30, driverName: "", driverPhone: "" })

  const openCreate = () => {
    setForm({ plateNo: "", model: "", capacity: 30, driverName: "", driverPhone: "" })
    setDialog({ mode: "create" })
  }
  const openEdit = (v: VehicleItem) => {
    setForm({ plateNo: v.plateNo, model: v.model ?? "", capacity: v.capacity, driverName: v.driverName ?? "", driverPhone: v.driverPhone ?? "" })
    setDialog({ mode: "edit", vehicle: v })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      plateNo: form.plateNo,
      model: form.model || undefined,
      capacity: form.capacity,
      driverName: form.driverName || undefined,
      driverPhone: form.driverPhone || undefined,
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest("/api/v1/transport/vehicles", { method: "POST", body: JSON.stringify(payload) })
        toast.success(tr.saved)
      } else if (dialog.vehicle) {
        await apiRequest(`/api/v1/transport/vehicles/${dialog.vehicle.id}`, { method: "PATCH", body: JSON.stringify(payload) })
        toast.success(tr.saved)
      }
      setDialog(null)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (v: VehicleItem) => {
    confirm.confirm({
      title: t.common.confirmDelete,
      description: v.plateNo,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/transport/vehicles/${v.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          await reload()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  // K5: issue (or rotate) a key — shown once, for the GPS tracker (device
  // key) and the driver console (/driver on the bus tablet, driver key).
  // Rotating replaces the old key AT ONCE: the user is asked first, with the
  // warning that the bus stops reporting until the new key is entered.
  const [issuedKey, setIssuedKey] = useState<{ plateNo: string; deviceKey: string } | null>(null)
  const issueKey = (v: VehicleItem, kind: "GPS" | "DRIVER") => {
    confirm.confirm({
      title: kind === "GPS" ? tr.deviceKeyConfirmTitle : tr.driverKeyConfirmTitle,
      description: tr.deviceKeyConfirmBody.replace("{plate}", v.plateNo),
      onConfirm: async () => {
        try {
          if (kind === "GPS") {
            const res = await apiRequest<{ plateNo: string; deviceKey: string }>(`/api/v1/transport/vehicles/${v.id}/device-key`, { method: "POST" })
            setIssuedKey(res)
          } else {
            const res = await apiRequest<{ plateNo: string; driverKey: string }>(`/api/v1/transport/vehicles/${v.id}/driver-key`, { method: "POST" })
            setIssuedKey({ plateNo: res.plateNo, deviceKey: res.driverKey })
          }
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  return (
    <div className="space-y-4" data-testid="transport-vehicles">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={openCreate}>+ {tr.newVehicle}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : vehicles.length === 0 ? (
        <p className="text-muted-foreground text-sm">{tr.noVehicles}</p>
      ) : (
        <div className="space-y-3">
          {vehicles.map((v) => (
            <Card key={v.id}>
              <CardContent className="flex flex-wrap items-start justify-between gap-2 px-4 py-4">
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold" dir="ltr">{v.plateNo}</h4>
                  <p className="text-muted-foreground text-xs">
                    {v.model ? `${tr.vehicleModel}: ${v.model} · ` : ""}
                    {tr.capacity}: <span dir="ltr">{v.capacity}</span>
                    {v.driverName ? ` · ${tr.driverName}: ${v.driverName}` : ""}
                    {v.driverPhone ? <span dir="ltr"> · {v.driverPhone}</span> : null}
                    {` · ${tr.tabRoutes}: `}
                    <span dir="ltr">{v.routeCount}</span>
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => issueKey(v, "GPS")} data-testid={`device-key-${v.plateNo}`}>{tr.deviceKeyButton}</Button>
                    <Button size="sm" variant="outline" onClick={() => issueKey(v, "DRIVER")} data-testid={`driver-key-${v.plateNo}`}>{tr.driverKeyButton}</Button>
                    <Button size="sm" variant="outline" onClick={() => openEdit(v)}>{t.common.edit}</Button>
                    <Button size="sm" variant="destructive" onClick={() => remove(v)}>{t.common.delete}</Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? tr.newVehicle : tr.editVehicle}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{tr.plateNo}</Label>
                <Input dir="ltr" value={form.plateNo} onChange={(e) => setForm({ ...form, plateNo: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{tr.capacity}</Label>
                <Input type="number" dir="ltr" min={1} max={100} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>{tr.vehicleModel}</Label>
              <Input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{tr.driverName}</Label>
                <Input value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{tr.driverPhone}</Label>
                <Input dir="ltr" value={form.driverPhone} onChange={(e) => setForm({ ...form, driverPhone: e.target.value })} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.plateNo}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* FUT-10: the freshly issued device key — the response is the only
          place the full key ever appears. */}
      <Dialog open={!!issuedKey} onOpenChange={(o) => !o && setIssuedKey(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr.deviceKeyTitle}</DialogTitle>
          </DialogHeader>
          {issuedKey && (
            <div className="grid gap-3">
              <p className="text-sm"><span dir="ltr" className="font-medium">{issuedKey.plateNo}</span></p>
              <p className="break-all rounded border bg-muted px-3 py-2 font-mono text-xs" dir="ltr" data-testid="issued-device-key">{issuedKey.deviceKey}</p>
              <p className="text-muted-foreground text-xs">{tr.deviceKeyHint}</p>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setIssuedKey(null)}>{tr.deviceKeyDone}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function RoutesTab({
  routes,
  vehicles,
  loading,
  reload,
  canManage,
  locale,
  confirm,
}: {
  routes: RouteItem[]
  vehicles: VehicleItem[]
  loading: boolean
  reload: () => Promise<void>
  canManage: boolean
  locale: string
  confirm: ReturnType<typeof useConfirm>
}) {
  const t = useT()
  const tr = t.transport
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; route?: RouteItem } | null>(null)
  const [form, setForm] = useState({ name: "", nameAr: "", vehicleId: "", stops: "" })

  const openCreate = () => {
    setForm({ name: "", nameAr: "", vehicleId: "", stops: "" })
    setDialog({ mode: "create" })
  }
  const openEdit = (r: RouteItem) => {
    setForm({ name: r.name, nameAr: r.nameAr ?? "", vehicleId: r.vehicleId ?? "", stops: parseStops(r.stops).join("\n") })
    setDialog({ mode: "edit", route: r })
  }

  const save = async () => {
    if (!dialog) return
    const payload = {
      name: form.name,
      nameAr: form.nameAr || undefined,
      vehicleId: form.vehicleId || undefined,
      stops: form.stops.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 30),
    }
    try {
      if (dialog.mode === "create") {
        await apiRequest("/api/v1/transport/routes", { method: "POST", body: JSON.stringify(payload) })
        toast.success(tr.saved)
      } else if (dialog.route) {
        await apiRequest(`/api/v1/transport/routes/${dialog.route.id}`, { method: "PATCH", body: JSON.stringify(payload) })
        toast.success(tr.saved)
      }
      setDialog(null)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = (r: RouteItem) => {
    confirm.confirm({
      title: t.common.confirmDelete,
      description: pick(locale, r.name, r.nameAr),
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/transport/routes/${r.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          await reload()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  return (
    <div className="space-y-4" data-testid="transport-routes">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={openCreate}>+ {tr.newRoute}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : routes.length === 0 ? (
        <p className="text-muted-foreground text-sm">{tr.noRoutes}</p>
      ) : (
        <div className="space-y-3">
          {routes.map((r) => {
            const stops = parseStops(r.stops)
            const utilization = routeUtilization({ capacity: r.vehicle?.capacity ?? 0, assigned: r.assignedCount })
            return (
              <Card key={r.id}>
                <CardContent className="space-y-2 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-semibold">{pick(locale, r.name, r.nameAr)}</h4>
                      <p className="text-muted-foreground text-xs">
                        {tr.vehicle}: {r.vehicle ? <span dir="ltr">{r.vehicle.plateNo}</span> : "—"} ·{" "}
                        {tr.studentsAssigned}: <span dir="ltr">{r.assignedCount}</span>
                        {r.vehicle ? ` · ${tr.capacity}: ` : ""}
                        {r.vehicle ? <span dir="ltr">{r.vehicle.capacity}</span> : null}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {utilizationBadge(utilization)}
                      {canManage && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => openEdit(r)}>{t.common.edit}</Button>
                          <Button size="sm" variant="destructive" onClick={() => remove(r)}>{t.common.delete}</Button>
                        </>
                      )}
                    </div>
                  </div>
                  {stops.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {stops.map((s, i) => (
                        <Badge key={`${s}-${i}`} variant="secondary">{s}</Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "create" ? tr.newRoute : tr.editRoute}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{tr.routeName}</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{tr.routeNameAr}</Label>
              <Input dir="rtl" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{tr.vehicle}</Label>
              <Select value={form.vehicleId || "none"} onValueChange={(v) => setForm({ ...form, vehicleId: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t.common.none}</SelectItem>
                  {vehicles.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      <span dir="ltr">{v.plateNo}</span>
                      {v.model ? ` · ${v.model}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{tr.stops}</Label>
              <Textarea rows={4} value={form.stops} onChange={(e) => setForm({ ...form, stops: e.target.value })} />
              <p className="text-muted-foreground text-xs">{tr.stopsHint}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={save} disabled={!form.name}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------

function AssignmentsTab({
  assignments,
  routes,
  summary,
  loading,
  reload,
  canManage,
  locale,
  confirm,
}: {
  assignments: AssignmentItem[]
  routes: RouteItem[]
  summary: SummaryData | null
  loading: boolean
  reload: () => Promise<void>
  canManage: boolean
  locale: string
  confirm: ReturnType<typeof useConfirm>
}) {
  const t = useT()
  const tr = t.transport
  const [routeFilter, setRouteFilter] = useState("all")
  const [assignOpen, setAssignOpen] = useState(false)
  const [students, setStudents] = useState<StudentOption[]>([])
  const [studentSearch, setStudentSearch] = useState("")
  const [form, setForm] = useState({ studentId: "", routeId: "", stopName: "", feeAmount: "0" })

  // Student picker: search against /api/v1/students while the dialog is open.
  useEffect(() => {
    if (!assignOpen) return
    const params = new URLSearchParams({ pageSize: "100" })
    if (studentSearch.trim()) params.set("search", studentSearch.trim())
    apiRequest<{ items: StudentOption[] }>(`/api/v1/students?${params.toString()}`)
      .then((d) => setStudents(d.items))
      .catch((e) => toast.error((e as Error).message))
  }, [assignOpen, studentSearch])

  const openAssign = () => {
    setForm({ studentId: "", routeId: "", stopName: "", feeAmount: "0" })
    setStudentSearch("")
    setAssignOpen(true)
  }

  const chosenRoute = routes.find((r) => r.id === form.routeId)
  const stopOptions = chosenRoute ? parseStops(chosenRoute.stops) : []

  const assign = async () => {
    const payload = {
      studentId: form.studentId,
      routeId: form.routeId,
      stopName: form.stopName || undefined,
      feeAmount: Number(form.feeAmount) || 0,
    }
    try {
      await apiRequest("/api/v1/transport/assignments", { method: "POST", body: JSON.stringify(payload) })
      toast.success(tr.saved)
      setAssignOpen(false)
      await reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const unassign = (a: AssignmentItem) => {
    confirm.confirm({
      title: tr.unassign,
      description: pick(locale, a.student.fullName, a.student.fullNameAr),
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/transport/assignments/${a.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          await reload()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const filtered = routeFilter === "all" ? assignments : assignments.filter((a) => a.routeId === routeFilter)

  return (
    <div className="space-y-4" data-testid="transport-assignments">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label>{tr.tabRoutes}</Label>
            <Select value={routeFilter} onValueChange={setRouteFilter}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                {routes.map((r) => (
                  <SelectItem key={r.id} value={r.id}>{pick(locale, r.name, r.nameAr)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {canManage && <Button onClick={openAssign}>+ {tr.assignStudent}</Button>}
      </div>

      {summary && (
        <div className="flex flex-wrap items-center gap-2">
          {routes.map((r) => (
            <Badge key={r.id} variant="outline" title={pick(locale, r.name, r.nameAr)}>
              {pick(locale, r.name, r.nameAr)}{" "}
              <span dir="ltr">
                {r.assignedCount}/{r.vehicle?.capacity ?? 0} · {routeUtilization({ capacity: r.vehicle?.capacity ?? 0, assigned: r.assignedCount })}%
              </span>
            </Badge>
          ))}
          <Badge variant="secondary">
            <span dir="ltr">{summary.studentsAssigned}</span> {tr.studentsAssigned}
          </Badge>
          <Badge variant="secondary">
            {tr.feeAmount}: <span dir="ltr">{summary.totalFeeMonthly}</span>
          </Badge>
        </div>
      )}

      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground text-sm">{tr.noAssignments}</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((a) => (
            <Card key={a.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {pick(locale, a.student.fullName, a.student.fullNameAr)}
                    <span className="text-muted-foreground ms-2 text-xs" dir="ltr">{a.student.studentNo}</span>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {tr.tabRoutes}: {pick(locale, a.route.name, a.route.nameAr)}
                    {a.route.vehiclePlate ? <> · {tr.vehicle}: <span dir="ltr">{a.route.vehiclePlate}</span></> : null}
                    {a.stopName ? ` · ${tr.stopName}: ${a.stopName}` : ""}
                    {` · ${tr.feeAmount}: `}
                    <span dir="ltr">{a.feeAmount}</span>
                  </p>
                </div>
                {canManage && (
                  <Button size="sm" variant="destructive" onClick={() => unassign(a)}>{tr.unassign}</Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={assignOpen} onOpenChange={(o) => !o && setAssignOpen(false)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr.assignStudent}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{t.common.search}</Label>
              <Input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>{tr.student}</Label>
              <Select value={form.studentId} onValueChange={(v) => setForm({ ...form, studentId: v })}>
                <SelectTrigger><SelectValue placeholder={t.common.select} /></SelectTrigger>
                <SelectContent>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {pick(locale, s.fullName, s.fullNameAr)}
                      <span dir="ltr">{s.studentNo ? ` · ${s.studentNo}` : ""}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>{tr.tabRoutes}</Label>
              <Select value={form.routeId} onValueChange={(v) => setForm({ ...form, routeId: v })}>
                <SelectTrigger><SelectValue placeholder={t.common.select} /></SelectTrigger>
                <SelectContent>
                  {routes.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {pick(locale, r.name, r.nameAr)}
                      {r.vehicle ? <> · <span dir="ltr">{r.vehicle.plateNo}</span></> : null}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{tr.stopName}</Label>
                {/* Stops of the chosen route as suggestions; free text stays allowed. */}
                <Input list="transport-route-stops" value={form.stopName} onChange={(e) => setForm({ ...form, stopName: e.target.value })} />
                <datalist id="transport-route-stops">
                  {stopOptions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div className="grid gap-1.5">
                <Label>{tr.feeAmount}</Label>
                <Input type="number" dir="ltr" min={0} step="0.01" value={form.feeAmount} onChange={(e) => setForm({ ...form, feeAmount: e.target.value })} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>{t.common.cancel}</Button>
            <Button onClick={assign} disabled={!form.studentId || !form.routeId}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}
