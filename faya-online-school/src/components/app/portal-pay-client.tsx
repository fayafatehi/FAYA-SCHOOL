"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, CreditCard } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { type Dictionary } from "@/components/app/locale-provider"
import { useLocale } from "@/components/app/locale-provider"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { formatDate, formatMoney } from "@/lib/utils"
import { buildIntentBody } from "@/lib/finance-forms"

type InvoiceRow = {
  id: string
  invoiceNo: string
  studentName: string
  studentNameAr: string | null
  remaining: number
  /** M4: the next open instalment's amount — the pay dialog offers it. */
  nextDueAmount?: number | null
  dueDate: string | null
  status: string
}
type IntentRow = {
  id: string
  invoiceNo: string
  amount: number
  method: string
  status: string
  reference: string | null
  walletName?: string | null
  createdAt: string
}
type WalletRow = {
  id: string
  name: string
  nameAr: string
  number: string
}

const METHODS = ["BANK_TRANSFER", "MANUAL", "CARD", "WALLET"] as const

function statusBadge(status: string): "success" | "warning" | "info" | "destructive" | "secondary" {
  if (status === "COMPLETED") return "success"
  if (status === "AWAITING_CONFIRMATION") return "warning"
  if (status === "PENDING") return "info"
  if (status === "FAILED" || status === "CANCELLED") return "destructive"
  return "secondary"
}

export function PortalPayClient({
  dict,
  locale,
  invoices,
  intents,
  cardEnabled = false,
  wallets = [],
}: {
  dict: Dictionary
  locale: string
  invoices: InvoiceRow[]
  intents: IntentRow[]
  /** Fix task 3: the card option renders only with a real gateway connected. */
  cardEnabled?: boolean
  /** M2: the school's active wallets — WALLET renders only when one exists. */
  wallets?: WalletRow[]
}) {
  const op = dict.onlinePay
  const router = useRouter()
  const [openInvoice, setOpenInvoice] = useState<InvoiceRow | null>(null)
  const [method, setMethod] = useState<(typeof METHODS)[number]>("BANK_TRANSFER")
  const [amount, setAmount] = useState("")
  const [reference, setReference] = useState("")
  const [walletId, setWalletId] = useState("")
  // CARD is hidden until a real gateway is connected; the intents API
  // rejects card intents without one as well. M2: WALLET appears only when
  // the school listed an active wallet.
  const methods = METHODS.filter((m) => (m !== "CARD" || cardEnabled) && (m !== "WALLET" || wallets.length > 0))
  const [busy, setBusy] = useState(false)

  const methodLabel = useMemo(
    () => ({ BANK_TRANSFER: op.methodBankTransfer, MANUAL: op.methodManual, CARD: op.methodCard, WALLET: op.methodWallet }),
    [op]
  )
  const chosenWallet = wallets.find((w) => w.id === walletId)

  async function submitIntent() {
    if (!openInvoice) return
    const value = Number(amount)
    if (!value || value <= 0 || value > openInvoice.remaining + 0.001) {
      toast.error(dict.common.errorGeneric)
      return
    }
    if ((method === "BANK_TRANSFER" || method === "WALLET") && reference.trim().length < 3) {
      toast.error(dict.common.errorGeneric)
      return
    }
    setBusy(true)
    try {
      // One builder for the screen and the tests — a test sends exactly the
      // body this form sends.
      await apiRequest("/api/v1/online-payments/intents", {
        method: "POST",
        body: JSON.stringify(buildIntentBody({ invoiceId: openInvoice.id, amount: value, method, reference, walletId })),
      })
      toast.success(op.intentCreated)
      setOpenInvoice(null)
      setAmount("")
      setReference("")
      setWalletId("")
      router.refresh()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : dict.common.errorGeneric)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/portal">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">{op.title}</h1>
            <p className="text-muted-foreground mt-1 text-sm">{op.payOnlineHint}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{op.payNow}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {invoices.length === 0 && <p className="text-muted-foreground text-sm">{dict.common.noResults}</p>}
            {invoices.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs" dir="ltr">{inv.invoiceNo}</span>
                    <Badge variant="outline">{inv.status}</Badge>
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-xs">
                    {locale === "ar" && inv.studentNameAr ? inv.studentNameAr : inv.studentName}
                    {inv.dueDate ? ` · ${formatDate(inv.dueDate, locale)}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-display font-bold">{formatMoney(inv.remaining, locale)}</span>
                  <Button
                    size="sm"
                    onClick={() => {
                      setOpenInvoice(inv)
                      setMethod("BANK_TRANSFER")
                      // M4: the next open part is offered first; the family
                      // can change it.
                      setAmount(String(inv.nextDueAmount && inv.nextDueAmount > 0 ? inv.nextDueAmount : inv.remaining))
                      setReference("")
                      setWalletId("")
                    }}
                  >
                    <CreditCard className="size-3.5" /> {op.payNow}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{op.tabIntents}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {intents.length === 0 && <p className="text-muted-foreground text-sm">{op.noIntents}</p>}
            {intents.map((it) => (
              <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm last:border-0">
                <div className="min-w-0">
                  <span className="font-mono text-xs" dir="ltr">{it.invoiceNo}</span>
                  <div className="text-muted-foreground text-xs">
                    {methodLabel[it.method as keyof typeof methodLabel] ?? it.method}
                    {it.walletName ? ` · ${it.walletName}` : ""}
                    {it.reference ? ` · ${it.reference}` : ""} · {formatDate(it.createdAt, locale)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-display font-semibold">{formatMoney(it.amount, locale)}</span>
                  <Badge variant={statusBadge(it.status)}>{it.status}</Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!openInvoice} onOpenChange={(v) => !v && setOpenInvoice(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{op.newIntent}</DialogTitle>
          </DialogHeader>
          {openInvoice && (
            <div className="space-y-3">
              <p className="text-muted-foreground text-sm">
                <span className="font-mono" dir="ltr">{openInvoice.invoiceNo}</span> · {op.remainingDue}:{" "}
                <span className="font-display font-semibold">{formatMoney(openInvoice.remaining, locale)}</span>
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="intent-method">{op.method}</Label>
                <Select
                  value={method}
                  onValueChange={(v) => {
                    setMethod(v as (typeof METHODS)[number])
                    setWalletId("")
                  }}
                >
                  <SelectTrigger id="intent-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {methods.map((m) => (
                      <SelectItem key={m} value={m}>
                        {methodLabel[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {/* M2: pick the school wallet and show the number to send to. */}
              {method === "WALLET" && (
                <div className="space-y-1.5">
                  <Label htmlFor="intent-wallet">{op.methodWallet}</Label>
                  <Select value={walletId} onValueChange={setWalletId}>
                    <SelectTrigger id="intent-wallet">
                      <SelectValue placeholder={dict.common.select} />
                    </SelectTrigger>
                    <SelectContent>
                      {wallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {locale === "ar" ? w.nameAr : w.name} ({w.number})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {chosenWallet && (
                    <p className="text-muted-foreground text-xs">
                      {op.sendTo}: <span className="font-mono" dir="ltr">{chosenWallet.number}</span>
                    </p>
                  )}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="intent-amount">{op.amount}</Label>
                <Input
                  id="intent-amount"
                  type="number"
                  min={1}
                  max={openInvoice.remaining}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="intent-reference">{op.reference}</Label>
                <Input
                  id="intent-reference"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={method === "BANK_TRANSFER" || method === "WALLET" ? "TRF-2026-0001" : "—"}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenInvoice(null)}>
              {dict.common.cancel}
            </Button>
            <Button onClick={submitIntent} disabled={busy}>
              {op.submitIntent}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
