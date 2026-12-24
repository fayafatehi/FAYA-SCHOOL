"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { CalendarDays, Calculator, Wallet, Lock } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { isPayrollRunLocked } from "@/lib/payroll"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { pick } from "@/components/app/portal/student-shared"
import { formatDate, formatMoney } from "@/lib/utils"

interface RefOption {
  id: string
  name: string
  nameAr: string | null
}

interface SalaryRow {
  id: string
  employeeNo: string
  fullName: string
  fullNameAr: string | null
  position: string
  department: { name: string; nameAr: string | null } | null
  basicSalary: number | null
  contractType: string | null
}

interface RunItem {
  id: string
  month: string
  status: string
  totalGross: number
  totalNet: number
  processedById: string | null
  payslipCount: number
}

interface PayslipRow {
  id: string
  employeeId: string
  basic: number
  allowances: number
  deductions: number
  net: number
  employee: {
    fullName: string
    fullNameAr: string | null
    employeeNo: string
    position: string
  }
}

interface RunDetail extends Omit<RunItem, "payslipCount"> {
  payslips: PayslipRow[]
}

interface LeaveRow {
  id: string
  type: string
  startDate: string
  endDate: string
  reason: string | null
  status: string
  employee: {
    id: string
    fullName: string
    fullNameAr: string | null
    employeeNo: string
    position: string
  }
}

function contractLabel(contractType: string | null, h: ReturnType<typeof useT>["hrPayroll"]): string {
  if (contractType === "FULL_TIME") return h.contractFullTime
  if (contractType === "PART_TIME") return h.contractPartTime
  if (contractType === "CONTRACT") return h.contractTemporary
  return "—"
}

function leaveDays(start: string, end: string): number {
  const s = new Date(start).setHours(0, 0, 0, 0)
  const e = new Date(end).setHours(0, 0, 0, 0)
  if (Number.isNaN(s) || Number.isNaN(e)) return 0
  return Math.round((e - s) / 86400000) + 1
}

/** Phase 7 admin: salaries & contracts, payroll runs + payslips, leave approvals. */
export function HrClient({ departments, canManage }: { departments: RefOption[]; canManage: boolean }) {
  const t = useT()
  const h = t.hrPayroll

  return (
    <div className="space-y-6" data-testid="hr-admin">
      <PageHeader title={h.title} subtitle={h.description} />
      <Tabs defaultValue="salaries">
        <TabsList className="flex-wrap">
          <TabsTrigger value="salaries"><Wallet className="size-4" /> {h.salaryInfo}</TabsTrigger>
          <TabsTrigger value="payroll"><Calculator className="size-4" /> {h.tabPayroll}</TabsTrigger>
          <TabsTrigger value="leave"><CalendarDays className="size-4" /> {h.tabLeave}</TabsTrigger>
        </TabsList>

        <TabsContent value="salaries">
          <SalariesTab departments={departments} canManage={canManage} />
        </TabsContent>

        <TabsContent value="payroll">
          <PayrollTab canManage={canManage} />
        </TabsContent>

        <TabsContent value="leave">
          <LeaveTab canManage={canManage} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Salaries & contracts
// ---------------------------------------------------------------------------

function SalariesTab({ departments, canManage }: { departments: RefOption[]; canManage: boolean }) {
  const t = useT()
  const h = t.hrPayroll
  const { locale } = useLocale()
  const [rows, setRows] = useState<SalaryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState("")
  const [deptId, setDeptId] = useState("all")
  // Draft edits keyed by employeeId; only dirty rows are sent on save.
  const [edits, setEdits] = useState<Record<string, { basicSalary: string; contractType: string }>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ pageSize: "100" })
      if (deptId !== "all") params.set("departmentId", deptId)
      if (search.trim()) params.set("search", search.trim())
      const data = await apiRequest<{ items: SalaryRow[] }>(`/api/v1/hr/salaries?${params.toString()}`)
      setRows(data.items)
      setEdits({})
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [deptId, search])

  useEffect(() => {
    void load()
  }, [load])

  const draftOf = (r: SalaryRow) =>
    edits[r.id] ?? {
      basicSalary: r.basicSalary === null ? "" : String(r.basicSalary),
      contractType: r.contractType ?? "NONE",
    }

  const setDraft = (r: SalaryRow, patch: Partial<{ basicSalary: string; contractType: string }>) => {
    setEdits((prev) => ({ ...prev, [r.id]: { ...draftOf(r), ...patch } }))
  }

  const isDirty = (r: SalaryRow) => {
    const draft = edits[r.id]
    if (!draft) return false
    const basic = r.basicSalary === null ? "" : String(r.basicSalary)
    return draft.basicSalary !== basic || draft.contractType !== (r.contractType ?? "NONE")
  }

  const save = async () => {
    const items = rows.filter(isDirty).map((r) => {
      const draft = draftOf(r)
      const raw = draft.basicSalary.trim()
      return {
        employeeId: r.id,
        basicSalary: raw === "" ? null : Number(raw),
        contractType: draft.contractType === "NONE" ? null : draft.contractType,
      }
    })
    if (items.length === 0) return
    if (items.some((i) => i.basicSalary === null || Number.isNaN(i.basicSalary) || i.basicSalary < 0 || i.basicSalary > 10_000_000)) {
      toast.error(t.common.errorGeneric)
      return
    }
    setSaving(true)
    try {
      await apiRequest("/api/v1/hr/salaries", { method: "PATCH", body: JSON.stringify({ items }) })
      toast.success(h.saved)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const dirtyCount = rows.filter(isDirty).length

  return (
    <div className="space-y-4" data-testid="hr-salaries">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label>{t.common.search}</Label>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
          </div>
          <div className="grid gap-1.5">
            <Label>{t.staff.department}</Label>
            <Select value={deptId} onValueChange={setDeptId}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>{pick(locale, d.name, d.nameAr)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {canManage && (
          <Button onClick={save} disabled={dirtyCount === 0 || saving}>
            {t.common.save}
            {dirtyCount > 0 ? ` (${dirtyCount})` : ""}
          </Button>
        )}
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t.common.noResults}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>{t.common.name}</TableHead>
              <TableHead>{h.employee}</TableHead>
              <TableHead>{h.basicSalary}</TableHead>
              <TableHead>{h.contractType}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const draft = draftOf(r)
              return (
                <TableRow key={r.id}>
                  <TableCell dir="ltr">{r.employeeNo}</TableCell>
                  <TableCell>{pick(locale, r.fullName, r.fullNameAr)}</TableCell>
                  <TableCell>
                    <span className="block text-sm">{r.position}</span>
                    <span className="text-muted-foreground block text-xs">
                      {r.department ? pick(locale, r.department.name, r.department.nameAr) : "—"}
                    </span>
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Input
                        type="number"
                        min={0}
                        className="w-32"
                        dir="ltr"
                        value={draft.basicSalary}
                        onChange={(e) => setDraft(r, { basicSalary: e.target.value })}
                      />
                    ) : (
                      <span dir="ltr">{r.basicSalary === null ? "—" : formatMoney(r.basicSalary, locale)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Select value={draft.contractType} onValueChange={(v) => setDraft(r, { contractType: v })}>
                        <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="NONE">—</SelectItem>
                          <SelectItem value="FULL_TIME">{h.contractFullTime}</SelectItem>
                          <SelectItem value="PART_TIME">{h.contractPartTime}</SelectItem>
                          <SelectItem value="CONTRACT">{h.contractTemporary}</SelectItem>
                        </SelectContent>
                      </Select>
                    ) : (
                      contractLabel(r.contractType, h)
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Payroll runs & payslips
// ---------------------------------------------------------------------------

function PayrollTab({ canManage }: { canManage: boolean }) {
  const t = useT()
  const h = t.hrPayroll
  const { locale } = useLocale()
  const confirm = useConfirm()
  const [runs, setRuns] = useState<RunItem[]>([])
  const [loading, setLoading] = useState(true)
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<RunDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [dialog, setDialog] = useState(false)
  const [form, setForm] = useState({ month: "", allowancesPercent: "10", deductionsPercent: "0" })

  const loadRuns = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: RunItem[] }>("/api/v1/hr/payroll-runs")
      setRuns(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadRuns()
  }, [loadRuns])

  const loadDetail = useCallback(async (runId: string) => {
    setDetailLoading(true)
    try {
      const data = await apiRequest<RunDetail>(`/api/v1/hr/payroll-runs/${runId}`)
      setDetail(data)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const toggleRun = (runId: string) => {
    if (openId === runId) {
      setOpenId(null)
      setDetail(null)
    } else {
      setOpenId(runId)
      void loadDetail(runId)
    }
  }

  const openCreate = () => {
    setForm({
      month: new Date().toISOString().slice(0, 7),
      allowancesPercent: "10",
      deductionsPercent: "0",
    })
    setDialog(true)
  }

  const createRun = async () => {
    try {
      const res = await apiRequest<{ id: string }>("/api/v1/hr/payroll-runs", {
        method: "POST",
        body: JSON.stringify({
          month: form.month,
          allowancesPercent: Number(form.allowancesPercent) || 0,
          deductionsPercent: Number(form.deductionsPercent) || 0,
        }),
      })
      toast.success(h.saved)
      setDialog(false)
      await loadRuns()
      setOpenId(res.id)
      void loadDetail(res.id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const processRun = (run: RunItem) => {
    confirm.confirm({
      title: h.process,
      description: `${h.month}: ${run.month}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/hr/payroll-runs/${run.id}`, {
            method: "PATCH",
            body: JSON.stringify({ action: "process" }),
          })
          toast.success(h.payrollProcessed)
          await loadRuns()
          if (openId === run.id) await loadDetail(run.id)
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  const removeRun = (run: RunItem) => {
    confirm.confirm({
      title: t.common.delete,
      description: `${h.month}: ${run.month}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/hr/payroll-runs/${run.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          if (openId === run.id) {
            setOpenId(null)
            setDetail(null)
          }
          await loadRuns()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  return (
    <div className="space-y-4" data-testid="hr-payroll">
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={openCreate}>+ {h.newRun}</Button>
        </div>
      )}
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : runs.length === 0 ? (
        <p className="text-muted-foreground text-sm">{h.noRuns}</p>
      ) : (
        <div className="space-y-3">
          {runs.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-3 px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold" dir="ltr">{r.month}</h4>
                    <p className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 text-xs">
                      <span>{h.totalGross}: <span dir="ltr">{formatMoney(r.totalGross, locale)}</span></span>
                      <span>{h.totalNet}: <span dir="ltr">{formatMoney(r.totalNet, locale)}</span></span>
                      <span>{h.viewPayslips}: <span dir="ltr">{r.payslipCount}</span></span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={r.status === "PROCESSED" ? "success" : "secondary"}>
                      {r.status === "PROCESSED" ? h.statusProcessed : h.statusDraft}
                    </Badge>
                    <Button size="sm" variant="outline" onClick={() => toggleRun(r.id)}>
                      {h.viewPayslips}
                    </Button>
                    {canManage && r.status === "DRAFT" && (
                      <>
                        <Button size="sm" onClick={() => processRun(r)}>{h.process}</Button>
                        <Button size="sm" variant="destructive" onClick={() => removeRun(r)}>
                          {t.common.delete}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {openId === r.id && (
                  <PayslipsTable
                    runId={r.id}
                    detail={detail}
                    loading={detailLoading}
                    canManage={canManage}
                    onChanged={async () => {
                      await loadRuns()
                      await loadDetail(r.id)
                    }}
                  />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialog} onOpenChange={(o) => !o && setDialog(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{h.newRun}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>{h.month}</Label>
              <Input type="month" dir="ltr" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} />
              <p className="text-muted-foreground text-xs">{h.monthHint}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>{h.allowances} %</Label>
                <Input type="number" min={0} max={50} dir="ltr" value={form.allowancesPercent} onChange={(e) => setForm({ ...form, allowancesPercent: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{h.deductions} %</Label>
                <Input type="number" min={0} max={50} dir="ltr" value={form.deductionsPercent} onChange={(e) => setForm({ ...form, deductionsPercent: e.target.value })} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(false)}>{t.common.cancel}</Button>
            <Button onClick={createRun} disabled={!form.month}>{t.common.save}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

function PayslipsTable({
  runId,
  detail,
  loading,
  canManage,
  onChanged,
}: {
  runId: string
  detail: RunDetail | null
  loading: boolean
  canManage: boolean
  onChanged: () => Promise<void>
}) {
  const t = useT()
  const h = t.hrPayroll
  const { locale } = useLocale()
  // Fix task 2: a processed run's payslips are locked — figures render
  // read-only and the save path never fires (the API rejects it as well).
  const locked = isPayrollRunLocked(detail?.status ?? "")
  const editable = canManage && !locked
  // Per-payslip draft edits; a row shows its inline save button when dirty.
  const [edits, setEdits] = useState<Record<string, { allowances: string; deductions: string }>>({})

  useEffect(() => {
    setEdits({})
  }, [runId, detail])

  const draftOf = (p: PayslipRow) =>
    edits[p.id] ?? { allowances: String(p.allowances), deductions: String(p.deductions) }

  const setDraft = (p: PayslipRow, patch: Partial<{ allowances: string; deductions: string }>) => {
    setEdits((prev) => ({ ...prev, [p.id]: { ...draftOf(p), ...patch } }))
  }

  const isDirty = (p: PayslipRow) => {
    const draft = edits[p.id]
    if (!draft) return false
    return draft.allowances !== String(p.allowances) || draft.deductions !== String(p.deductions)
  }

  const saveRow = async (p: PayslipRow) => {
    const draft = draftOf(p)
    const allowances = Number(draft.allowances)
    const deductions = Number(draft.deductions)
    if (Number.isNaN(allowances) || Number.isNaN(deductions) || allowances < 0 || deductions < 0) {
      toast.error(t.common.errorGeneric)
      return
    }
    try {
      await apiRequest(`/api/v1/hr/payroll-runs/${runId}/payslips/${p.id}`, {
        method: "PATCH",
        body: JSON.stringify({ allowances, deductions }),
      })
      toast.success(h.saved)
      setEdits((prev) => {
        const next = { ...prev }
        delete next[p.id]
        return next
      })
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (loading) return <p className="text-muted-foreground text-sm">…</p>
  if (!detail) return null

  return (
    <div className="rounded-md border bg-muted/30 p-3">
      {locked && (
        <p className="text-muted-foreground mb-2 flex items-center gap-1.5 text-xs" data-testid="payslips-locked">
          <Lock className="size-3.5" /> {h.payslipsLocked}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{h.employee}</TableHead>
            <TableHead>{h.basic}</TableHead>
            <TableHead>{h.allowances}</TableHead>
            <TableHead>{h.deductions}</TableHead>
            <TableHead>{h.net}</TableHead>
            {editable && <TableHead>{t.common.actions}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {detail.payslips.map((p) => {
            const draft = draftOf(p)
            return (
              <TableRow key={p.id}>
                <TableCell>
                  <span className="block text-sm font-medium">{pick(locale, p.employee.fullName, p.employee.fullNameAr)}</span>
                  <span className="text-muted-foreground block text-xs">
                    <span dir="ltr">{p.employee.employeeNo}</span> · {p.employee.position}
                  </span>
                </TableCell>
                <TableCell dir="ltr">{formatMoney(p.basic, locale)}</TableCell>
                <TableCell>
                  {editable ? (
                    <Input
                      type="number"
                      min={0}
                      className="w-24"
                      dir="ltr"
                      value={draft.allowances}
                      onChange={(e) => setDraft(p, { allowances: e.target.value })}
                    />
                  ) : (
                    <span dir="ltr">{formatMoney(p.allowances, locale)}</span>
                  )}
                </TableCell>
                <TableCell>
                  {editable ? (
                    <Input
                      type="number"
                      min={0}
                      className="w-24"
                      dir="ltr"
                      value={draft.deductions}
                      onChange={(e) => setDraft(p, { deductions: e.target.value })}
                    />
                  ) : (
                    <span dir="ltr">{formatMoney(p.deductions, locale)}</span>
                  )}
                </TableCell>
                <TableCell dir="ltr" className="font-medium">{formatMoney(p.net, locale)}</TableCell>
                {editable && (
                  <TableCell>
                    {isDirty(p) && (
                      <Button size="sm" variant="outline" onClick={() => saveRow(p)}>{t.common.save}</Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Leave approvals
// ---------------------------------------------------------------------------

function LeaveTab({ canManage }: { canManage: boolean }) {
  const t = useT()
  const h = t.hrPayroll
  const { locale } = useLocale()
  const [rows, setRows] = useState<LeaveRow[]>([])
  const [loading, setLoading] = useState(true)
  const [acting, setActing] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: LeaveRow[] }>("/api/v1/leave-requests?pageSize=50")
      setRows(data.items)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const decide = async (row: LeaveRow, status: "APPROVED" | "REJECTED") => {
    setActing(row.id)
    try {
      await apiRequest(`/api/v1/leave-requests/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      })
      toast.success(h.saved)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setActing(null)
    }
  }

  const statusBadge = (status: string) => {
    if (status === "APPROVED") return <Badge variant="success">{h.statusApproved}</Badge>
    if (status === "REJECTED") return <Badge variant="destructive">{h.statusRejected}</Badge>
    return <Badge variant="warning">{h.statusPending}</Badge>
  }

  return (
    <div className="space-y-4" data-testid="hr-leave">
      {loading ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{h.noLeaveRequests}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{h.employee}</TableHead>
              <TableHead>{h.leaveType}</TableHead>
              <TableHead>{t.common.date}</TableHead>
              <TableHead>{h.days}</TableHead>
              <TableHead>{t.common.status}</TableHead>
              {canManage && <TableHead>{t.common.actions}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <span className="block text-sm font-medium">{pick(locale, r.employee.fullName, r.employee.fullNameAr)}</span>
                  <span className="text-muted-foreground block text-xs">
                    <span dir="ltr">{r.employee.employeeNo}</span> · {r.employee.position}
                  </span>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{r.type}</Badge>
                </TableCell>
                <TableCell dir="ltr" className="whitespace-nowrap">
                  {formatDate(r.startDate, locale)} → {formatDate(r.endDate, locale)}
                </TableCell>
                <TableCell dir="ltr">{leaveDays(r.startDate, r.endDate)}</TableCell>
                <TableCell>{statusBadge(r.status)}</TableCell>
                {canManage && (
                  <TableCell>
                    {r.status === "PENDING" ? (
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          disabled={acting === r.id}
                          onClick={() => decide(r, "APPROVED")}
                        >
                          {h.approve}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={acting === r.id}
                          onClick={() => decide(r, "REJECTED")}
                        >
                          {h.reject}
                        </Button>
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
