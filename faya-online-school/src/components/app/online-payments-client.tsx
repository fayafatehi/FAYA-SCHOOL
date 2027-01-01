"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { CheckCircle2, CreditCard, Printer, XCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest } from "@/components/app/api-client"
import { DataTable } from "@/components/app/data-table"
import { formatDateTime, formatMoney } from "@/lib/utils"

interface IntentItem {
  id: string
  invoiceId: string
  invoiceNo: string
  studentName: string
  studentNameAr: string | null
  studentNo: string
  amount: number
  method: string
  provider: string
  reference: string | null
  /** M2: the wallet's name as it was on the day the request was sent. */
  walletName?: string | null
  /** M2: a booked payment already carries this reference — finance sees this before confirming. */
  duplicateReference?: boolean
  status: string
  receiptNo: string | null
  paymentId: string | null
  completedAt: string | null
  createdAt: string
}

interface GatewayConfig {
  provider: "MANUAL" | "HTTP"
  bankName?: string
  accountNo?: string
  iban?: string
  instructions?: string
  gatewayUrl?: string
  apiKey?: string
}

const STATUS_VARIANT: Record<string, "success" | "warning" | "info" | "destructive"> = {
  COMPLETED: "success",
  AWAITING_CONFIRMATION: "warning",
  PENDING: "info",
  CANCELLED: "destructive",
  FAILED: "destructive",
}

/** Phase 8 admin: online payment intents (confirm/reject) + gateway provider settings. */
export function OnlinePaymentsClient({ canManage }: { canManage: boolean }) {
  const t = useT()
  const op = t.onlinePay

  return (
    <div className="space-y-6" data-testid="online-payments">
      <PageHeader title={op.title} subtitle={op.description} />
      <Tabs defaultValue="intents">
        <TabsList className="flex-wrap">
          <TabsTrigger value="intents"><CreditCard className="size-4" /> {op.tabIntents}</TabsTrigger>
          <TabsTrigger value="gateway"><CheckCircle2 className="size-4" /> {op.tabGateway}</TabsTrigger>
        </TabsList>

        <TabsContent value="intents">
          <IntentsTab canManage={canManage} />
        </TabsContent>

        <TabsContent value="gateway">
          <div className="grid gap-4 lg:grid-cols-2">
            <GatewayTab />
            <WalletsTab canManage={canManage} />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Payment intents
// ---------------------------------------------------------------------------

function IntentsTab({ canManage }: { canManage: boolean }) {
  const t = useT()
  const { locale } = useLocale()
  const op = t.onlinePay
  const confirm = useConfirm()

  const [items, setItems] = useState<IntentItem[]>([])
  const [meta, setMeta] = useState({ page: 1, pages: 1 })
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState("all")
  const [loading, setLoading] = useState(true)
  const [confirming, setConfirming] = useState<IntentItem | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page) })
      if (status !== "all") params.set("status", status)
      const data = await apiRequest<{ items: IntentItem[]; meta: { page: number; pages: number } }>(
        `/api/v1/online-payments/intents?${params.toString()}`
      )
      setItems(data.items)
      setMeta({ page: data.meta.page, pages: data.meta.pages })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [page, status])

  useEffect(() => {
    void load()
  }, [load])

  const statusLabel = (s: string) =>
    s === "PENDING"
      ? op.statusPending
      : s === "AWAITING_CONFIRMATION"
        ? op.statusAwaiting
        : s === "COMPLETED"
          ? op.statusCompleted
          : s === "FAILED"
            ? op.statusFailed
            : op.statusCancelled

  const methodLabel = (m: string) =>
    m === "BANK_TRANSFER" ? op.methodBankTransfer : m === "CARD" ? op.methodCard : m === "WALLET" ? op.methodWallet : op.methodManual

  const doConfirm = async () => {
    if (!confirming) return
    setBusy(true)
    try {
      await apiRequest(`/api/v1/online-payments/intents/${confirming.id}/confirm`, { method: "POST" })
      toast.success(op.paidViaIntent)
      setConfirming(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const reject = (it: IntentItem) => {
    confirm.confirm({
      title: op.reject,
      description: `${it.invoiceNo} — ${formatMoney(it.amount, locale)}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/online-payments/intents/${it.id}/reject`, { method: "POST" })
          toast.success(t.common.saved)
          await load()
        } catch (e) {
          toast.error((e as Error).message)
        }
      },
    })
  }

  return (
    <div className="space-y-4" data-testid="online-payments-intents">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t.common.all}</SelectItem>
            <SelectItem value="PENDING">{op.statusPending}</SelectItem>
            <SelectItem value="AWAITING_CONFIRMATION">{op.statusAwaiting}</SelectItem>
            <SelectItem value="COMPLETED">{op.statusCompleted}</SelectItem>
            <SelectItem value="CANCELLED">{op.statusCancelled}</SelectItem>
            <SelectItem value="FAILED">{op.statusFailed}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="py-0">
        <CardContent className="py-0">
          <DataTable<IntentItem>
            loading={loading}
            rows={items}
            page={meta.page}
            pages={meta.pages}
            onPageChange={(p) => setPage(p)}
            empty={op.noIntents}
            columns={[
              { key: "createdAt", header: t.common.date, render: (r) => <span dir="ltr">{formatDateTime(r.createdAt, locale)}</span> },
              { key: "invoiceNo", header: op.invoice, render: (r) => <span className="font-mono text-xs" dir="ltr">{r.invoiceNo}</span> },
              {
                key: "student",
                header: t.finance.student,
                render: (r) => <div className="font-medium">{locale === "ar" && r.studentNameAr ? r.studentNameAr : r.studentName}</div>,
              },
              { key: "amount", header: op.amount, render: (r) => formatMoney(r.amount, locale) },
              {
                key: "method",
                header: op.method,
                render: (r) => (
                  <Badge variant="secondary">
                    {methodLabel(r.method)}
                    {r.walletName ? ` · ${r.walletName}` : ""}
                  </Badge>
                ),
              },
              {
                key: "reference",
                header: op.reference,
                render: (r) => (
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="font-mono text-xs" dir="ltr">{r.reference ?? "—"}</span>
                    {/* M2: a booked payment already carries this reference. */}
                    {r.duplicateReference && (
                      <Badge variant="warning" title={op.duplicateReferenceHint}>
                        ⚠ {op.duplicateReference}
                      </Badge>
                    )}
                  </span>
                ),
              },
              {
                key: "status",
                header: t.common.status,
                render: (r) => <Badge variant={STATUS_VARIANT[r.status] ?? "secondary"}>{statusLabel(r.status)}</Badge>,
              },
              {
                key: "actions",
                header: t.common.actions,
                className: "w-56",
                render: (r) => (
                  <div className="flex flex-wrap gap-1">
                    {canManage && r.status === "AWAITING_CONFIRMATION" && (
                      <Button size="sm" variant="outline" onClick={() => setConfirming(r)}>
                        <CheckCircle2 className="size-3.5" /> {op.confirm}
                      </Button>
                    )}
                    {canManage && (r.status === "AWAITING_CONFIRMATION" || r.status === "PENDING") && (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => reject(r)}>
                        <XCircle className="size-3.5" /> {op.reject}
                      </Button>
                    )}
                    {r.status === "COMPLETED" && r.paymentId && (
                      <Button asChild variant="ghost" size="sm">
                        <a href={`/admin/print/receipt/${r.paymentId}`}>
                          <Printer className="size-3.5" /> {t.printDocs.print}
                        </a>
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>

      <Dialog open={!!confirming} onOpenChange={(o) => !o && setConfirming(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{op.confirm}</DialogTitle>
          </DialogHeader>
          {confirming && (
            <div className="grid gap-3">
              <p className="text-muted-foreground text-sm">{op.confirmHint}</p>
              <div className="rounded-md border bg-muted/30 p-3 text-sm">
                <div className="flex justify-between py-0.5">
                  <span className="text-muted-foreground">{op.invoice}</span>
                  <span className="font-mono" dir="ltr">{confirming.invoiceNo}</span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-muted-foreground">{op.amount}</span>
                  <span className="font-semibold" dir="ltr">{formatMoney(confirming.amount, locale)}</span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-muted-foreground">{op.reference}</span>
                  <span className="font-mono" dir="ltr">{confirming.reference ?? "—"}</span>
                </div>
                {confirming.walletName && (
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">{op.methodWallet}</span>
                    <span>{confirming.walletName}</span>
                  </div>
                )}
                {confirming.duplicateReference && (
                  <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">⚠ {op.duplicateReferenceHint}</p>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>{t.common.cancel}</Button>
            <Button onClick={doConfirm} disabled={busy}>
              <CheckCircle2 className="size-4" /> {op.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirm.confirmDialog}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Gateway settings
// ---------------------------------------------------------------------------

function GatewayTab() {
  const t = useT()
  const op = t.onlinePay
  const [form, setForm] = useState<GatewayConfig>({ provider: "MANUAL" })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    apiRequest<GatewayConfig>("/api/v1/online-payments/gateway")
      .then((cfg) => setForm({ provider: cfg.provider, bankName: cfg.bankName ?? "", accountNo: cfg.accountNo ?? "", iban: cfg.iban ?? "", instructions: cfg.instructions ?? "", gatewayUrl: cfg.gatewayUrl ?? "", apiKey: cfg.apiKey ?? "" }))
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false))
  }, [])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const saved = await apiRequest<GatewayConfig>("/api/v1/online-payments/gateway", {
        method: "PUT",
        body: JSON.stringify({
          provider: form.provider,
          bankName: form.bankName || undefined,
          accountNo: form.accountNo || undefined,
          iban: form.iban || undefined,
          instructions: form.instructions || undefined,
          gatewayUrl: form.gatewayUrl || undefined,
          apiKey: form.apiKey || undefined,
        }),
      })
      setForm({ provider: saved.provider, bankName: saved.bankName ?? "", accountNo: saved.accountNo ?? "", iban: saved.iban ?? "", instructions: saved.instructions ?? "", gatewayUrl: saved.gatewayUrl ?? "", apiKey: saved.apiKey ?? "" })
      toast.success(t.common.saved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="text-muted-foreground text-sm">…</p>

  return (
    <Card className="max-w-2xl" data-testid="online-payments-gateway">
      <CardContent className="px-4 py-4">
        <form onSubmit={save} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{op.method}</Label>
            <Select value={form.provider} onValueChange={(v) => setForm({ ...form, provider: v as "MANUAL" | "HTTP" })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="MANUAL">{op.providerManual}</SelectItem>
                <SelectItem value="HTTP">{op.providerHttp}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>{op.bankName}</Label>
              <Input value={form.bankName ?? ""} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label>{op.bankAccount}</Label>
              <Input dir="ltr" value={form.accountNo ?? ""} onChange={(e) => setForm({ ...form, accountNo: e.target.value })} />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label>{op.bankIban}</Label>
            <Input dir="ltr" value={form.iban ?? ""} onChange={(e) => setForm({ ...form, iban: e.target.value })} />
          </div>

          <div className="grid gap-1.5">
            <Label>{op.instructions}</Label>
            <Textarea rows={3} value={form.instructions ?? ""} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          </div>

          {form.provider === "HTTP" && (
            <div className="grid gap-3 rounded-md border bg-muted/30 p-3">
              <div className="grid gap-1.5">
                <Label>{op.gatewayUrl}</Label>
                <Input dir="ltr" placeholder="https://…" value={form.gatewayUrl ?? ""} onChange={(e) => setForm({ ...form, gatewayUrl: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>{op.apiKey}</Label>
                <Input dir="ltr" type="password" value={form.apiKey ?? ""} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={saving}>{op.saveGateway}</Button>
          </div>
          <p className="text-muted-foreground text-xs">{op.gatewayHint}</p>
          <p className="text-muted-foreground text-xs">{op.maskedHint}</p>
        </form>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// School wallets (M2) — the list families pay to, beside the bank details.
// ---------------------------------------------------------------------------

interface WalletRow {
  id: string
  name: string
  nameAr: string
  number: string
  active: boolean
}

function WalletsTab({ canManage }: { canManage: boolean }) {
  const t = useT()
  const { locale } = useLocale()
  const op = t.onlinePay
  const confirm = useConfirm()
  const [rows, setRows] = useState<WalletRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // The list on the server is not empty: an empty one can be saved over it.
  const [hadWallets, setHadWallets] = useState(false)

  useEffect(() => {
    apiRequest<WalletRow[]>("/api/v1/online-payments/wallets")
      .then((list) => {
        setRows(list.map((w) => ({ ...w })))
        setHadWallets(list.length > 0)
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false))
  }, [])

  const update = (idx: number, patch: Partial<WalletRow>) => {
    setRows(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  }

  const addRow = () => {
    setRows([...rows, { id: crypto.randomUUID(), name: "", nameAr: "", number: "", active: true }])
  }

  const removeRow = (idx: number) => {
    confirm.confirm({
      title: op.removeWallet,
      description: rows[idx].name || op.walletNumber,
      onConfirm: async () => {
        setRows(rows.filter((_, i) => i !== idx))
      },
    })
  }

  const save = async () => {
    // A half-filled wallet is not dropped without a word.
    if (rows.some((r) => !r.name.trim() !== !r.number.trim())) {
      toast.error(op.walletIncomplete)
      return
    }
    setSaving(true)
    try {
      const saved = await apiRequest<WalletRow[]>("/api/v1/online-payments/wallets", {
        method: "PUT",
        body: JSON.stringify({
          wallets: rows.filter((r) => r.name.trim() && r.number.trim()),
        }),
      })
      setRows(saved.map((w) => ({ ...w })))
      setHadWallets(saved.length > 0)
      toast.success(t.common.saved)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card data-testid="online-payments-wallets">
      <CardContent className="px-4 py-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <h3 className="font-medium">{op.walletsTitle}</h3>
            <p className="text-muted-foreground text-xs">{op.walletsHint}</p>
          </div>
          {canManage && (
            <Button type="button" variant="outline" size="sm" onClick={addRow}>
              + {op.addWallet}
            </Button>
          )}
        </div>
        {loading ? (
          <p className="text-muted-foreground text-sm">…</p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{op.noWallets}</p>
        ) : (
          <div className="space-y-2">
            {rows.map((w, idx) => (
              <div key={w.id} className="grid gap-2 rounded-md border p-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input placeholder={op.walletName} value={w.name} onChange={(e) => update(idx, { name: e.target.value })} />
                  <Input placeholder={op.walletNameAr} value={w.nameAr} onChange={(e) => update(idx, { nameAr: e.target.value })} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input dir="ltr" className="w-44" placeholder={op.walletNumber} value={w.number} onChange={(e) => update(idx, { number: e.target.value })} />
                  <label className="flex items-center gap-1.5 text-sm">
                    <Checkbox checked={w.active} onCheckedChange={(v) => update(idx, { active: v === true })} />
                    {op.walletActive}
                  </label>
                  {canManage && (
                    <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => removeRow(idx)}>
                      <XCircle className="size-3.5" /> {t.common.delete}
                    </Button>
                  )}
                </div>
                {!w.active && (
                  <p className="text-muted-foreground text-xs">
                    {locale === "ar" ? "محفظة موقوفة، ولا تقبل دفعات جديدة." : "Inactive wallet, takes no new payments."}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
        {canManage && (rows.length > 0 || hadWallets) && (
          <div className="mt-3">
            <Button type="button" onClick={save} disabled={saving}>{op.saveWallets}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
