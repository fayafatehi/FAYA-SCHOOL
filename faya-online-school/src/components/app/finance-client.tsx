"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, Trash2, Wallet, Receipt, Landmark, Wand2, Pencil, Check, X, Banknote, Printer } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DataTable } from "@/components/app/data-table"
import { PageHeader } from "@/components/app/page-header"
import { useT, useLocale } from "@/components/app/locale-provider"
import { useConfirm } from "@/components/app/confirm"
import { apiRequest, ApiError } from "@/components/app/api-client"
import { formatDate, formatDateTime, formatMoney } from "@/lib/utils"
import { maxRefundable } from "@/lib/finance-extras"
import { buildCountBody, buildCreditNoteBody, buildInvoiceBody, buildPaymentBody, buildPlanBody, channelKey, monthlyDates, type CountChannel } from "@/lib/finance-forms"
import { owedAfterRefund, toGiveBackOf } from "@/lib/invoice-money"
import { paymentMethodLabel } from "@/lib/payment-methods"

interface FeeTypeRow {
  id: string
  code: string
  name: string
  nameAr: string
  amount: number
  frequency: string
  isActive: boolean
  _count: { invoiceItems: number }
}
interface InvoiceRow {
  id: string
  invoiceNo: string
  studentName: string
  studentNameAr: string | null
  studentNo: string
  issueDate: string
  dueDate: string | null
  status: string
  subtotal: number
  discount: number
  // S5: why the discount waits for approval — shown on the waiting list.
  discountReason: string | null
  total: number
  paid: number
  // M3: the one rule for what is owed — the server sends the numbers.
  credited: number
  refunded: number
  toGiveBack: number
  balance: number
  // M4: the plan and its worked-out fields.
  instalments: { number: number; dueDate: string; amount: number }[]
  overdueAmount: number
  nextDueDate: string | null
  nextDueAmount: number
  /** Why the invoice has its plan. Staff only. */
  planReason: string | null
  payments: { id: string; receiptNo: string; amount: number; method: string; paidAt: string }[]
}
interface ExpenseRow {
  id: string
  category: string
  description: string
  amount: number
  spentAt: string
}
interface Summary {
  invoicedTotal: number
  paidTotal: number
  outstandingTotal: number
  expensesTotal: number
  invoiceCount: number
}
interface StudentOption {
  id: string
  fullName: string
  fullNameAr: string | null
  studentNo: string
}
interface AcademicYearOption {
  id: string
  name: string
  nameAr: string
  isActive: boolean
}
interface GradeLevelOption {
  id: string
  name: string
  nameAr: string
}
interface WalletOption {
  id: string
  name: string
  nameAr: string
  number: string
  active: boolean
}
interface StructureRow {
  id: string
  amount: number
  isActive: boolean
  feeTypeId: string
  feeType: { id: string; code: string; name: string; nameAr: string; frequency: string }
  gradeLevelId: string
  gradeLevel: { id: string; name: string; nameAr: string }
  academicYearId: string
  academicYear: { id: string; name: string; nameAr: string }
}
interface RefundRow {
  id: string
  paymentId: string
  amount: number
  reason: string
  status: string
  createdAt: string
  decidedAt: string | null
  requestedBy: string | null
  decidedBy: string | null
  paidBy?: string | null
  paidAt?: string | null
  method?: string | null
  walletName?: string | null
  reference?: string | null
  payment: {
    id: string
    receiptNo: string
    amount: number
    paidAt: string
    invoiceNo: string
    studentId: string
    studentName: string
    studentNameAr: string | null
    studentNo: string
    // M3: the invoice's numbers under the one rule — the "owes X again"
    // warning on the refund form and the approval reads owed from here.
    invoice: { owed: number; toGiveBack: number }
  }
  refundable: number
}

interface CreditNoteRow {
  id: string
  creditNo: string
  invoiceId: string
  invoiceNo: string
  studentId: string
  studentName: string
  studentNameAr: string | null
  studentNo: string | null
  amount: number
  reason: string
  status: string
  createdAt: string
  decidedAt: string | null
  requestedBy: string | null
  decidedBy: string | null
  owed: number
  toGiveBack: number
}
interface PaymentOption {
  id: string
  receiptNo: string
  amount: number
  invoiceNo: string
  studentName: string
  studentNameAr: string | null
  studentNo: string
}

const INV_VARIANT: Record<string, "success" | "warning" | "destructive" | "info" | "secondary"> = {
  PAID: "success",
  PARTIALLY_PAID: "warning",
  ISSUED: "info",
  OVERDUE: "destructive",
  DRAFT: "secondary",
  CANCELLED: "secondary",
}
const REFUND_VARIANT: Record<string, "success" | "warning" | "destructive" | "info" | "secondary"> = {
  PENDING: "warning",
  APPROVED: "info",
  PAID: "success",
  REJECTED: "destructive",
}

export function FinanceClient({
  students,
  academicYears,
  gradeLevels,
  wallets,
  canManage,
  canApprove,
}: {
  students: StudentOption[]
  academicYears: AcademicYearOption[]
  gradeLevels: GradeLevelOption[]
  /** M2: the school's wallet list (may be empty) for the pay dialog. */
  wallets: WalletOption[]
  canManage: boolean
  // S5: finance:approve — sees the waiting-for-approval list and its buttons.
  canApprove: boolean
}) {
  const t = useT()
  const f = t.finance
  const e = t.financeExtra
  const { locale } = useLocale()
  const { confirm, confirmDialog } = useConfirm()

  const [summary, setSummary] = useState<Summary | null>(null)
  const [feeTypes, setFeeTypes] = useState<FeeTypeRow[]>([])
  const [invoices, setInvoices] = useState<InvoiceRow[]>([])
  const [invMeta, setInvMeta] = useState({ page: 1, pages: 1, total: 0 })
  const [expenses, setExpenses] = useState<ExpenseRow[]>([])
  const [invSearch, setInvSearch] = useState("")
  const [invStatus, setInvStatus] = useState("all")
  const [loading, setLoading] = useState(true)

  // dialogs
  const [feeDialog, setFeeDialog] = useState(false)
  const [feeForm, setFeeForm] = useState({ code: "", name: "", nameAr: "", amount: 0, frequency: "ANNUAL" })
  const [invoiceDialog, setInvoiceDialog] = useState(false)
  const [invForm, setInvForm] = useState({ studentId: "", dueDate: "", discount: 0, discountReason: "", academicYearId: "", items: [{ description: "", quantity: 1, unitAmount: 0, feeTypeId: "" }] })
  const [payDialog, setPayDialog] = useState<InvoiceRow | null>(null)
  const [payForm, setPayForm] = useState({ amount: 0, method: "CASH", reference: "", walletId: "" })
  const [receipt, setReceipt] = useState<{ receiptNo: string; invoice: InvoiceRow; amount: number; method: string; walletName?: string; paidAt: string } | null>(null)
  const [expenseDialog, setExpenseDialog] = useState(false)
  const [expenseForm, setExpenseForm] = useState({ category: "UTILITIES", description: "", amount: 0, spentAt: "" })
  const [saving, setSaving] = useState(false)

  // fee structures
  const [structures, setStructures] = useState<StructureRow[]>([])
  const [structYear, setStructYear] = useState("")
  const [structGrade, setStructGrade] = useState("")
  // Fix task 1: after generation, list who was skipped and why.
  const [skipReport, setSkipReport] = useState<{ studentId: string; studentNo: string | null; name: string; nameAr: string | null; reason: string }[] | null>(null)
  const [structLoading, setStructLoading] = useState(false)
  const [structDialog, setStructDialog] = useState(false)
  const [structEdit, setStructEdit] = useState<StructureRow | null>(null)
  const [structForm, setStructForm] = useState({ academicYearId: "", gradeLevelId: "", feeTypeId: "", amount: 0, isActive: true })

  // refunds
  const [refunds, setRefunds] = useState<RefundRow[]>([])
  const [refundStatus, setRefundStatus] = useState("all")
  const [refundDialog, setRefundDialog] = useState(false)
  const [refundForm, setRefundForm] = useState({ paymentId: "", amount: 0, reason: "" })
  const [paymentOptions, setPaymentOptions] = useState<PaymentOption[]>([])
  // S5: the waiting-for-approval lists, for finance:approve holders.
  const [waitingInvoices, setWaitingInvoices] = useState<InvoiceRow[]>([])
  const [pendingRefunds, setPendingRefunds] = useState<RefundRow[]>([])
  // M3: waiting credit notes live in the same waiting-for-approval tab.
  const [waitingNotes, setWaitingNotes] = useState<CreditNoteRow[]>([])
  const [cancelDialog, setCancelDialog] = useState<InvoiceRow | null>(null)
  const [cancelReason, setCancelReason] = useState("")
  // The whole invoice, or only a part of it.
  const [creditWhole, setCreditWhole] = useState(true)
  const [creditAmount, setCreditAmount] = useState("")
  const [paidDialog, setPaidDialog] = useState<RefundRow | null>(null)
  const [paidForm, setPaidForm] = useState({ method: "CASH", reference: "", walletId: "" })
  // M4: splitting an open invoice into instalments.
  const [splitDialog, setSplitDialog] = useState<InvoiceRow | null>(null)
  const [splitForm, setSplitForm] = useState(NEW_PLAN)
  // M4: splitting a whole fee generation — the same parts and dates for all.
  const [genSplitForm, setGenSplitForm] = useState(NEW_PLAN)
  const [genSplitBusy, setGenSplitBusy] = useState(false)

  const loadAll = useCallback(
    async (page = 1) => {
      setLoading(true)
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: "10" })
        if (invSearch) params.set("search", invSearch)
        if (invStatus !== "all") params.set("status", invStatus)
        const [s, ft, inv, ex, rf] = await Promise.all([
          apiRequest<Summary>("/api/v1/finance?kind=summary"),
          apiRequest<FeeTypeRow[]>("/api/v1/finance?kind=fee-types"),
          apiRequest<{ meta: typeof invMeta; items: InvoiceRow[] }>(`/api/v1/finance?${params}`),
          apiRequest<ExpenseRow[]>("/api/v1/finance?kind=expenses"),
          apiRequest<{ items: RefundRow[] }>("/api/v1/finance/refunds"),
        ])
        setSummary(s)
        setFeeTypes(ft)
        setInvoices(inv.items)
        setInvMeta(inv.meta)
        setExpenses(ex)
        setRefunds(rf.items)
        if (canApprove) {
          // S5: what waits for a decision — DRAFT invoices and PENDING refunds.
          const [wi, pr] = await Promise.all([
            apiRequest<{ items: InvoiceRow[] }>("/api/v1/finance?status=DRAFT&pageSize=100"),
            apiRequest<{ items: RefundRow[] }>("/api/v1/finance/refunds?status=PENDING"),
          ])
          setWaitingInvoices(wi.items)
          setPendingRefunds(pr.items)
          // M3: waiting credit notes join the same tab.
          apiRequest<{ items: CreditNoteRow[] }>("/api/v1/finance/credit-notes?status=PENDING")
            .then((cn) => setWaitingNotes(cn.items))
            .catch(() => setWaitingNotes([]))
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
      } finally {
        setLoading(false)
      }
    },
    [invSearch, invStatus, t, canApprove]
  )

  useEffect(() => {
    const timer = setTimeout(() => loadAll(1), invSearch ? 350 : 0)
    return () => clearTimeout(timer)
  }, [invSearch, invStatus]) // eslint-disable-line react-hooks/exhaustive-deps

  async function createFeeType(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/finance?kind=fee-types", { method: "POST", body: JSON.stringify(feeForm) })
      toast.success(t.common.saved)
      setFeeDialog(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function deleteFeeType(ft: FeeTypeRow) {
    confirm({
      title: t.common.confirmDelete,
      description: ft.name,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/finance?kind=fee-types&id=${ft.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          loadAll()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
        }
      },
    })
  }

  async function createInvoice(ev: React.FormEvent) {
    ev.preventDefault()
    if (invForm.items.every((i) => !i.description)) {
      toast.error(f.noItems)
      return
    }
    // S5: a discount waits for another person's approval and needs a reason.
    const discount = Number(invForm.discount) || 0
    if (discount > 0 && !invForm.discountReason.trim()) {
      toast.error(e.discountReasonRequired)
      return
    }
    setSaving(true)
    try {
      // M1: one builder for the screen and the tests — a test sends exactly
      // the body this form sends.
      const created = await apiRequest<{ status?: string }>("/api/v1/finance?kind=invoice", {
        method: "POST",
        body: JSON.stringify(buildInvoiceBody(invForm)),
      })
      toast.success(created?.status === "DRAFT" ? e.invoiceWaiting : f.invoiceCreated)
      setInvoiceDialog(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  // S5: approve or reject a waiting (DRAFT) invoice — finance:approve only.
  async function decideInvoice(inv: InvoiceRow, action: "APPROVE" | "REJECT") {
    try {
      await apiRequest(`/api/v1/finance/invoices/${inv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      })
      toast.success(e.saved)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  function rejectInvoice(inv: InvoiceRow) {
    confirm({
      title: e.rejectInvoice,
      description: inv.invoiceNo,
      onConfirm: async () => {
        await decideInvoice(inv, "REJECT")
      },
    })
  }

  // M2: the book-again choice after a duplicate reference — one transfer that
  // really pays for two children.
  async function sendPayment(body: ReturnType<typeof buildPaymentBody>) {
    return apiRequest<{ receiptNo: string }>("/api/v1/finance", { method: "POST", body: JSON.stringify(body) })
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault()
    if (!payDialog) return
    // M2: a reference is required for wallet and bank-transfer payments.
    if ((payForm.method === "WALLET" || payForm.method === "BANK_TRANSFER") && payForm.reference.trim().length < 3) {
      toast.error(f.referenceRequired)
      return
    }
    setSaving(true)
    try {
      const body = buildPaymentBody({ invoiceId: payDialog.id, amount: payForm.amount, method: payForm.method, reference: payForm.reference, walletId: payForm.walletId })
      const res = await sendPayment(body)
      toast.success(f.paymentRecorded)
      const paidInv = { ...payDialog, paid: payDialog.paid + Number(payForm.amount), balance: payDialog.balance - Number(payForm.amount) }
      const walletName = payForm.method === "WALLET" ? wallets.find((w) => w.id === payForm.walletId)?.name : undefined
      setReceipt({
        receiptNo: res.receiptNo,
        invoice: paidInv,
        amount: Number(payForm.amount),
        method: payForm.method,
        walletName,
        paidAt: new Date().toISOString(),
      })
      setPayDialog(null)
      loadAll()
    } catch (err) {
      // M2: the same reference twice — offer the deliberate book-again choice
      // (one transfer often pays for two children). The server tells which
      // receipt already carries it.
      if (err instanceof ApiError && err.code === "DUPLICATE_REFERENCE") {
        const receiptNo = (err.details as { receiptNo?: string } | undefined)?.receiptNo
        setSaving(false)
        confirm({
          title: f.duplicateReference,
          description: receiptNo ? `${f.alreadyOnReceipt}: ${receiptNo}` : t.onlinePay.duplicateReferenceHint,
          confirmLabel: f.bookAnyway,
          onConfirm: async () => {
            setSaving(true)
            try {
              const res = await sendPayment(buildPaymentBody({ invoiceId: payDialog.id, amount: payForm.amount, method: payForm.method, reference: payForm.reference, walletId: payForm.walletId, sameTransfer: true }))
              toast.success(f.paymentRecorded)
              const walletName = payForm.method === "WALLET" ? wallets.find((w) => w.id === payForm.walletId)?.name : undefined
              setReceipt({
                receiptNo: res.receiptNo,
                invoice: { ...payDialog, paid: payDialog.paid + Number(payForm.amount), balance: payDialog.balance - Number(payForm.amount) },
                amount: Number(payForm.amount),
                method: payForm.method,
                walletName,
                paidAt: new Date().toISOString(),
              })
              setPayDialog(null)
              loadAll()
            } catch (e2) {
              toast.error(e2 instanceof Error ? e2.message : t.common.errorGeneric)
            } finally {
              setSaving(false)
            }
          },
        })
        return
      }
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function createExpense(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await apiRequest("/api/v1/finance?kind=expenses", { method: "POST", body: JSON.stringify({ ...expenseForm, amount: Number(expenseForm.amount) }) })
      toast.success(t.common.saved)
      setExpenseDialog(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function deleteExpense(ex: ExpenseRow) {
    confirm({
      title: t.common.confirmDelete,
      description: ex.description,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/finance?kind=expenses&id=${ex.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          loadAll()
        } catch (e) {
          toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
        }
      },
    })
  }

  // ------------------------------------------- fee structures & refunds

  async function loadStructures() {
    if (!structYear || !structGrade) return
    setStructLoading(true)
    try {
      const params = new URLSearchParams({ academicYearId: structYear, gradeLevelId: structGrade })
      const res = await apiRequest<{ items: StructureRow[] }>(`/api/v1/finance/fee-structures?${params}`)
      setStructures(res.items)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setStructLoading(false)
    }
  }

  useEffect(() => {
    if (!structYear && academicYears.length > 0) {
      setStructYear(academicYears.find((y) => y.isActive)?.id ?? academicYears[0].id)
    }
    if (!structGrade && gradeLevels.length > 0) setStructGrade(gradeLevels[0].id)
  }, [academicYears, gradeLevels, structYear, structGrade])

  useEffect(() => {
    loadStructures()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structYear, structGrade])

  async function submitStructure(ev: React.FormEvent) {
    ev.preventDefault()
    setSaving(true)
    try {
      if (structEdit) {
        await apiRequest(`/api/v1/finance/fee-structures/${structEdit.id}`, {
          method: "PATCH",
          body: JSON.stringify({ amount: Number(structForm.amount), isActive: structForm.isActive }),
        })
      } else {
        await apiRequest("/api/v1/finance/fee-structures", {
          method: "POST",
          body: JSON.stringify({
            academicYearId: structForm.academicYearId,
            gradeLevelId: structForm.gradeLevelId,
            feeTypeId: structForm.feeTypeId,
            amount: Number(structForm.amount),
          }),
        })
      }
      toast.success(e.saved)
      setStructDialog(false)
      loadStructures()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  function deleteStructure(row: StructureRow) {
    confirm({
      title: t.common.confirmDelete,
      description: `${row.feeType.name} · ${row.gradeLevel.name}`,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/finance/fee-structures/${row.id}`, { method: "DELETE" })
          toast.success(t.common.deleted)
          loadStructures()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  function generateInvoices() {
    if (!structYear || !structGrade) return
    const year = academicYears.find((y) => y.id === structYear)
    const grade = gradeLevels.find((g) => g.id === structGrade)
    confirm({
      title: e.generateInvoices,
      description: `${year?.name ?? ""} · ${grade?.name ?? ""}`,
      confirmLabel: t.common.confirm,
      onConfirm: async () => {
        try {
          const res = await apiRequest<{
            invoices: number
            items: number
            billed: { studentId: string; studentNo: string | null; name: string; nameAr: string; feeTypes: string[] }[]
            skipped: { studentId: string; studentNo: string | null; name: string; nameAr: string | null; reason: string }[]
          }>("/api/v1/finance/fee-structures/generate", {
            method: "POST",
            body: JSON.stringify({ academicYearId: structYear, gradeLevelId: structGrade }),
          })
          toast.success(`${e.invoicesGenerated}: ${res.invoices}`)
          if (res.skipped.length > 0) setSkipReport(res.skipped)
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
        }
      },
    })
  }

  async function openRefundDialog() {
    setRefundForm({ paymentId: "", amount: 0, reason: "" })
    setRefundDialog(true)
    try {
      // Payment picker source: the existing invoices listing already embeds
      // each invoice's payments, so no dedicated payments endpoint is needed.
      const res = await apiRequest<{ items: InvoiceRow[] }>("/api/v1/finance?page=1&pageSize=100")
      const opts: PaymentOption[] = []
      for (const inv of res.items) {
        for (const pm of inv.payments) {
          opts.push({
            id: pm.id,
            receiptNo: pm.receiptNo,
            amount: pm.amount,
            invoiceNo: inv.invoiceNo,
            studentName: inv.studentName,
            studentNameAr: inv.studentNameAr,
            studentNo: inv.studentNo,
          })
        }
      }
      setPaymentOptions(opts)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  function refundableFor(paymentId: string): number {
    const pm = paymentOptions.find((p) => p.id === paymentId)
    if (!pm) return 0
    const mine = refunds.filter((r) => r.paymentId === paymentId).map((r) => ({ amount: r.amount, status: r.status }))
    return maxRefundable({ amount: pm.amount, refunds: mine })
  }

  async function createRefund(ev: React.FormEvent) {
    ev.preventDefault()
    if (Number(refundForm.amount) > refundableFor(refundForm.paymentId)) {
      toast.error(f.paymentExceeds)
      return
    }
    setSaving(true)
    try {
      await apiRequest("/api/v1/finance/refunds", {
        method: "POST",
        body: JSON.stringify({ paymentId: refundForm.paymentId, amount: Number(refundForm.amount), reason: refundForm.reason }),
      })
      toast.success(e.saved)
      setRefundDialog(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function decideRefund(refund: RefundRow, status: "APPROVED" | "REJECTED" | "PAID") {
    try {
      // M3: marking a refund as paid records the channel and moves the money
      // off the invoice's paid amount — the server recomputes the status.
      const body =
        status === "PAID"
          ? { status, method: paidForm.method, reference: paidForm.reference, walletId: paidForm.walletId }
          : { status }
      await apiRequest(`/api/v1/finance/refunds/${refund.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      })
      toast.success(e.saved)
      setPaidDialog(null)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  // M3: "Cancel this invoice" asks for a credit note that takes everything
  // not credited yet (the server works the amount out).
  async function cancelInvoice() {
    if (!cancelDialog) return
    if (cancelReason.trim().length < 3) {
      toast.error(e.creditReasonRequired)
      return
    }
    if (!creditWhole && !(Number(creditAmount) > 0)) {
      toast.error(e.creditAmountRequired)
      return
    }
    setSaving(true)
    try {
      await apiRequest("/api/v1/finance/credit-notes", {
        method: "POST",
        body: JSON.stringify(buildCreditNoteBody({ invoiceId: cancelDialog.id, whole: creditWhole, amount: creditAmount, reason: cancelReason })),
      })
      toast.success(e.creditNoteAsked)
      setCancelDialog(null)
      setCancelReason("")
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  // What the school would hold beyond the bill after this credit note.
  const creditGiveBack = cancelDialog
    ? toGiveBackOf({ ...cancelDialog, credited: creditWhole ? cancelDialog.total : cancelDialog.credited + (Number(creditAmount) || 0) })
    : 0

  // M4: split an open invoice — the parts sum to exactly the total, the
  // dates go up, and the owed never changes. A plan can be replaced while
  // the invoice is open, with a reason (logged).
  async function splitInvoice() {
    if (!splitDialog) return
    if (splitForm.dueDates.some((d) => !d)) {
      toast.error(e.splitNeedsDate)
      return
    }
    if (splitForm.reason.trim().length < 3) {
      toast.error(e.splitNeedsReason)
      return
    }
    setSaving(true)
    try {
      await apiRequest("/api/v1/finance/instalments", {
        method: "POST",
        body: JSON.stringify(buildPlanBody({ invoiceId: splitDialog.id }, splitForm)),
      })
      toast.success(e.splitDone)
      setSplitDialog(null)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  // M4: split a WHOLE fee generation — every open invoice of the year +
  // grade carries the same plan (same parts, same dates).
  async function splitGeneration() {
    if (!structYear || !structGrade) return
    if (genSplitForm.dueDates.some((d) => !d)) {
      toast.error(e.splitNeedsDate)
      return
    }
    if (genSplitForm.reason.trim().length < 3) {
      toast.error(e.splitNeedsReason)
      return
    }
    setGenSplitBusy(true)
    try {
      const res = await apiRequest<{ invoices: { invoiceNo: string; parts: number }[] }>("/api/v1/finance/instalments", {
        method: "POST",
        body: JSON.stringify(buildPlanBody({ academicYearId: structYear, gradeLevelId: structGrade }, genSplitForm)),
      })
      toast.success(`${e.splitDone}: ${res.invoices.length}`)
      setGenSplitForm(NEW_PLAN)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setGenSplitBusy(false)
    }
  }

  // M3: decide a waiting credit note — finance:approve, another person; the
  // server re-reads the invoice in the transaction and refuses anything that
  // would pass its total.
  async function decideNote(note: CreditNoteRow, status: "APPROVED" | "REJECTED") {
    try {
      await apiRequest(`/api/v1/finance/credit-notes/${note.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      })
      toast.success(e.saved)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    }
  }

  function rejectRefund(refund: RefundRow) {
    confirm({
      title: e.rejectRefund,
      description: refund.payment.receiptNo,
      onConfirm: async () => {
        await decideRefund(refund, "REJECTED")
      },
    })
  }

  // M3: the approval says it in plain words — after the refund the family
  // owes the amount again, unless a credit note took it off first.
  function approveRefund(refund: RefundRow) {
    const owesAgain = owedAfterRefund(refund.payment.invoice, refund.amount)
    confirm({
      title: e.approveRefund,
      description: owesAgain > 0 ? `${e.refundOwesAgain}: ${formatMoney(owesAgain, locale)}` : e.refundOwesNothing,
      onConfirm: async () => {
        await decideRefund(refund, "APPROVED")
      },
    })
  }

  const paidOwesAgain = paidDialog ? owedAfterRefund(paidDialog.payment.invoice, paidDialog.amount) : 0

  function openPaidDialog(refund: RefundRow) {
    setPaidForm({ method: "CASH", reference: "", walletId: "" })
    setPaidDialog(refund)
  }

  const outstanding = summary?.outstandingTotal ?? 0
  const CAT_LABELS: Record<string, string> = {
    SALARIES: f.catSalaries,
    UTILITIES: f.catUtilities,
    SUPPLIES: f.catSupplies,
    MAINTENANCE: f.catMaintenance,
    OTHER: f.catOther,
  }
  const METHOD_LABELS: Record<string, string> = {
    CASH: f.cash,
    BANK_TRANSFER: f.bankTransfer,
    CARD: f.card,
    ONLINE: f.online,
    WALLET: f.wallet,
  }
  const FREQ_LABELS: Record<string, string> = {
    ONE_TIME: f.oneTime,
    MONTHLY: f.monthly,
    TERM: f.perTerm,
    ANNUAL: f.annual,
  }
  const STATUS_LABELS: Record<string, string> = {
    DRAFT: f.invDraft,
    ISSUED: f.invIssued,
    PARTIALLY_PAID: f.invPartial,
    PAID: f.invPaid,
    OVERDUE: f.invOverdue,
    CANCELLED: f.invCancelled,
  }

  return (
    <div>
      <PageHeader title={f.title} subtitle={f.subtitle} />

      {/* summary cards */}
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="py-4">
          <CardContent className="flex items-center gap-3 px-4">
            <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-lg">
              <Landmark className="size-5" />
            </div>
            <div>
              <div className="text-muted-foreground text-xs font-medium">{f.collected}</div>
              <div className="font-display text-lg font-bold">{summary ? formatMoney(summary.paidTotal, locale) : "…"}</div>
            </div>
          </CardContent>
        </Card>
        <Card className="py-4">
          <CardContent className="flex items-center gap-3 px-4">
            <div className="flex size-10 items-center justify-center rounded-lg bg-warning-soft text-warning-text">
              <Wallet className="size-5" />
            </div>
            <div>
              <div className="text-muted-foreground text-xs font-medium">{f.outstanding}</div>
              <div className="font-display text-lg font-bold">{summary ? formatMoney(outstanding, locale) : "…"}</div>
            </div>
          </CardContent>
        </Card>
        <Card className="py-4">
          <CardContent className="flex items-center gap-3 px-4">
            <div className="bg-destructive/10 text-destructive flex size-10 items-center justify-center rounded-lg">
              <Receipt className="size-5" />
            </div>
            <div>
              <div className="text-muted-foreground text-xs font-medium">{f.expenses}</div>
              <div className="font-display text-lg font-bold">{summary ? formatMoney(summary.expensesTotal, locale) : "…"}</div>
            </div>
          </CardContent>
        </Card>
        <Card className="py-4">
          <CardContent className="px-4">
            <div className="text-muted-foreground text-xs font-medium">{f.invoicesCount}</div>
            <div className="font-display text-lg font-bold">{summary?.invoiceCount ?? "…"}</div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">{f.invoices}</TabsTrigger>
          {canApprove && <TabsTrigger value="approvals">{e.tabApprovals}</TabsTrigger>}
          {canManage && <TabsTrigger value="closings">{e.tabClosings}</TabsTrigger>}
          <TabsTrigger value="fees">{f.fees}</TabsTrigger>
          <TabsTrigger value="expenses">{f.expenses}</TabsTrigger>
          <TabsTrigger value="structures">{e.tabStructures}</TabsTrigger>
          <TabsTrigger value="refunds">{e.tabRefunds}</TabsTrigger>
        </TabsList>

        {/* ----------------------------------------------- invoices */}
        <TabsContent value="invoices" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Button
                onClick={() => {
                  // M1: the school year starts at the active year; the school
                  // may clear it — the invoice then bills by its issue date.
                  setInvForm({ studentId: "", dueDate: "", discount: 0, discountReason: "", academicYearId: academicYears.find((y) => y.isActive)?.id ?? "", items: [{ description: "", quantity: 1, unitAmount: 0, feeTypeId: "" }] })
                  setInvoiceDialog(true)
                }}
              >
                <Plus className="size-4" /> {f.addInvoice}
              </Button>
            )}
            <Input placeholder={t.common.search} value={invSearch} onChange={(e) => setInvSearch(e.target.value)} className="w-56" />
            <Select value={invStatus} onValueChange={setInvStatus}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                {Object.keys(STATUS_LABELS).map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card className="py-0">
            <CardContent className="py-0">
              <DataTable<InvoiceRow>
                loading={loading}
                rows={invoices}
                page={invMeta.page}
                pages={invMeta.pages}
                onPageChange={(p) => loadAll(p)}
                empty={t.common.noResults}
                columns={[
                  { key: "invoiceNo", header: f.invoiceNo, render: (r) => <span className="font-mono text-xs" dir="ltr">{r.invoiceNo}</span> },
                  {
                    key: "student",
                    header: f.student,
                    render: (r) => (
                      <div>
                        <div className="font-medium">{locale === "ar" && r.studentNameAr ? r.studentNameAr : r.studentName}</div>
                        <div className="text-muted-foreground font-mono text-xs" dir="ltr">
                          {r.studentNo}
                        </div>
                      </div>
                    ),
                  },
                  { key: "issueDate", header: f.issueDate, render: (r) => formatDate(r.issueDate, locale) },
                  { key: "total", header: f.total, render: (r) => formatMoney(r.total, locale) },
                  { key: "paid", header: f.paid, render: (r) => formatMoney(r.paid, locale) },
                  {
                    key: "balance",
                    header: f.balance,
                    render: (r) => <span className={r.balance > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{formatMoney(r.balance, locale)}</span>,
                  },
                  {
                    key: "status",
                    header: t.common.status,
                    render: (r) => (
                      <div className="flex flex-col items-start gap-1">
                        <Badge variant={INV_VARIANT[r.status] ?? "secondary"}>{STATUS_LABELS[r.status] ?? r.status}</Badge>
                        {/* S5: the "waiting for approval" sign on a discounted draft. */}
                        {r.status === "DRAFT" && <Badge variant="warning">{e.waitingSign}</Badge>}
                        {/* M4: late money and the next date, worked out by the server. */}
                        {r.status !== "DRAFT" && r.overdueAmount > 0 && (
                          <Badge variant="destructive">{f.invOverdue}: {formatMoney(r.overdueAmount, locale)}</Badge>
                        )}
                        {r.status !== "DRAFT" && r.nextDueDate && (
                          <span className="text-muted-foreground text-xs">
                            {e.nextPart}: {formatMoney(r.nextDueAmount, locale)} · {formatDate(r.nextDueDate, locale)}
                          </span>
                        )}
                        {r.toGiveBack > 0 && <span className="text-xs">{e.cancelGiveBack}: {formatMoney(r.toGiveBack, locale)}</span>}
                      </div>
                    ),
                  },
                  {
                    key: "actions",
                    header: t.common.actions,
                    className: "w-28",
                    render: (r) => (
                      <div className="flex flex-col items-start gap-1">
                        {/* S5: a DRAFT takes no payment — no pay button on one. */}
                        {canManage && r.balance > 0 && r.status !== "DRAFT" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPayDialog(r)
                              setPayForm({ amount: r.balance, method: "CASH", reference: "", walletId: "" })
                            }}
                          >
                            <Wallet className="size-3.5" /> {f.recordPayment}
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setReceipt({ receiptNo: r.payments[0]?.receiptNo ?? "—", invoice: r, amount: r.payments[0]?.amount ?? 0, method: r.payments[0]?.method ?? "CASH", paidAt: r.payments[0]?.paidAt ?? r.issueDate })}>
                            <Receipt className="size-3.5" /> {f.receiptNo}
                          </Button>
                        )}
                        {r.payments.map((p) => (
                          <Button key={p.id} asChild variant="ghost" size="sm">
                            <a href={`/admin/print/receipt/${p.id}`}>
                              <Printer className="size-3.5" /> {t.printDocs.print}
                            </a>
                          </Button>
                        ))}
                        {/* M3: a wrong invoice comes back through a credit note. */}
                        {canManage && r.status !== "DRAFT" && r.status !== "CANCELLED" && (
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setCancelDialog(r); setCancelReason(""); setCreditWhole(true); setCreditAmount("") }}>
                            <X className="size-3.5" /> {e.cancelInvoice}
                          </Button>
                        )}
                        {/* M4: split an open invoice into instalments. */}
                        {canManage && r.status !== "DRAFT" && r.status !== "CANCELLED" && (
                          <Button size="sm" variant="ghost" onClick={() => { setSplitDialog(r); setSplitForm(r.instalments.length > 0 ? { dueDates: r.instalments.map((p) => p.dueDate.slice(0, 10)), reason: "" } : NEW_PLAN) }}>
                            <Wand2 className="size-3.5" /> {e.splitInvoice}
                          </Button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>
        </TabsContent>

        {/* ------------------------------- S5: waiting for approval (finance:approve) */}
        {canApprove && (
          <TabsContent value="approvals" className="space-y-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{e.tabApprovals}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-muted-foreground mb-2 text-xs font-medium">{f.invoices}</p>
                  {waitingInvoices.length === 0 && <p className="text-muted-foreground text-sm">{e.approvalsEmpty}</p>}
                  <div className="space-y-2">
                    {waitingInvoices.map((inv) => (
                      <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                        <div>
                          <span className="font-mono text-xs" dir="ltr">{inv.invoiceNo}</span>
                          <div className="text-muted-foreground text-xs">
                            {locale === "ar" && inv.studentNameAr ? inv.studentNameAr : inv.studentName} · {formatMoney(inv.subtotal, locale)}
                          </div>
                          {inv.discountReason && <div className="text-muted-foreground mt-0.5 max-w-72 truncate text-xs" title={inv.discountReason}>{inv.discountReason}</div>}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{formatMoney(inv.total, locale)}</span>
                          <span className="text-muted-foreground text-xs">{e.approvalsDiscount}: {formatMoney(inv.discount, locale)}</span>
                          <Badge variant="secondary">{e.waitingSign}</Badge>
                          <Button size="sm" variant="outline" onClick={() => decideInvoice(inv, "APPROVE")}>
                            <Check className="size-3.5" /> {e.approveInvoice}
                          </Button>
                          <Button size="sm" variant="outline" className="text-destructive" onClick={() => rejectInvoice(inv)}>
                            <X className="size-3.5" /> {e.rejectInvoice}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-muted-foreground mb-2 text-xs font-medium">{e.tabRefunds}</p>
                  {pendingRefunds.length === 0 && <p className="text-muted-foreground text-sm">{e.approvalsEmpty}</p>}
                  <div className="space-y-2">
                    {pendingRefunds.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                        <div>
                          <span className="font-mono text-xs" dir="ltr">{r.payment.receiptNo}</span>
                          <div className="text-muted-foreground text-xs">
                            {locale === "ar" && r.payment.studentNameAr ? r.payment.studentNameAr : r.payment.studentName} · {formatMoney(r.amount, locale)}
                          </div>
                          <div className="text-muted-foreground mt-0.5 max-w-72 truncate text-xs" title={r.reason}>{r.reason}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={REFUND_VARIANT[r.status] ?? "secondary"}>{r.status}</Badge>
                          <Button size="sm" variant="outline" onClick={() => approveRefund(r)}>
                            <Check className="size-3.5" /> {e.approveRefund}
                          </Button>
                          <Button size="sm" variant="outline" className="text-destructive" onClick={() => rejectRefund(r)}>
                            <X className="size-3.5" /> {e.rejectRefund}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-muted-foreground mb-2 text-xs font-medium">{e.tabCreditNotes}</p>
                  {waitingNotes.length === 0 && <p className="text-muted-foreground text-sm">{e.approvalsEmpty}</p>}
                  <div className="space-y-2">
                    {waitingNotes.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                        <div>
                          <span className="font-mono text-xs" dir="ltr">{c.creditNo}</span>
                          <div className="text-muted-foreground text-xs">
                            {c.invoiceNo} · {locale === "ar" && c.studentNameAr ? c.studentNameAr : c.studentName} · {formatMoney(c.amount, locale)}
                          </div>
                          <div className="text-muted-foreground mt-0.5 max-w-72 truncate text-xs" title={c.reason}>{c.reason}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="warning">{e.waitingSign}</Badge>
                          <Button size="sm" variant="outline" onClick={() => decideNote(c, "APPROVED")}>
                            <Check className="size-3.5" /> {e.approveNote}
                          </Button>
                          <Button size="sm" variant="outline" className="text-destructive" onClick={() => decideNote(c, "REJECTED")}>
                            <X className="size-3.5" /> {e.rejectNote}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* ----------------------------------------------- fee types */}
        <TabsContent value="fees" className="space-y-3">
          {canManage && (
            <Button
              onClick={() => {
                setFeeForm({ code: "", name: "", nameAr: "", amount: 0, frequency: "ANNUAL" })
                setFeeDialog(true)
              }}
            >
              <Plus className="size-4" /> {f.addFeeType}
            </Button>
          )}
          <Card className="py-0">
            <CardContent className="py-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.feeCode}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{t.common.name}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.amount}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.frequency}</th>
                    <th className="w-16 px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {feeTypes.map((ft) => (
                    <tr key={ft.id} className="hover:bg-muted/40 border-b last:border-0">
                      <td className="px-3 py-2.5 font-mono text-xs" dir="ltr">{ft.code}</td>
                      <td className="px-3 py-2.5">
                        {locale === "ar" ? ft.nameAr : ft.name}
                        {!ft.isActive && <Badge variant="secondary" className="ms-2">{t.common.inactive}</Badge>}
                      </td>
                      <td className="px-3 py-2.5">{formatMoney(ft.amount, locale)}</td>
                      <td className="px-3 py-2.5">{FREQ_LABELS[ft.frequency]}</td>
                      <td className="px-3 py-2.5">
                        {canManage && (
                          <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => deleteFeeType(ft)}>
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ----------------------------------------------- expenses */}
        <TabsContent value="expenses" className="space-y-3">
          {canManage && (
            <Button
              onClick={() => {
                setExpenseForm({ category: "UTILITIES", description: "", amount: 0, spentAt: "" })
                setExpenseDialog(true)
              }}
            >
              <Plus className="size-4" /> {f.addExpense}
            </Button>
          )}
          <Card className="py-0">
            <CardContent className="py-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.expenseCategory}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.expenseDesc}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.expenseAmount}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.expenseDate}</th>
                    <th className="w-16 px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((ex) => (
                    <tr key={ex.id} className="hover:bg-muted/40 border-b last:border-0">
                      <td className="px-3 py-2.5">
                        <Badge variant="outline">{CAT_LABELS[ex.category] ?? ex.category}</Badge>
                      </td>
                      <td className="px-3 py-2.5">{ex.description}</td>
                      <td className="px-3 py-2.5">{formatMoney(ex.amount, locale)}</td>
                      <td className="px-3 py-2.5">{formatDate(ex.spentAt, locale)}</td>
                      <td className="px-3 py-2.5">
                        {canManage && (
                          <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => deleteExpense(ex)}>
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ----------------------------------------------- fee structures */}
        <TabsContent value="structures" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <>
                <Button
                  onClick={() => {
                    setStructEdit(null)
                    setStructForm({ academicYearId: structYear, gradeLevelId: structGrade, feeTypeId: feeTypes[0]?.id ?? "", amount: 0, isActive: true })
                    setStructDialog(true)
                  }}
                >
                  <Plus className="size-4" /> {e.newStructure}
                </Button>
                <Button variant="outline" onClick={generateInvoices} disabled={!structYear || !structGrade} data-testid="generate-invoices">
                  <Wand2 className="size-4" /> {e.generateInvoices}
                </Button>
              </>
            )}
            {/* M4: split the whole generation's invoices into instalments. */}
            {canManage && (
              <Card className="py-0">
                <CardContent className="py-3">
                  <div className="flex flex-wrap items-end gap-2 text-sm">
                    <PlanDates dates={genSplitForm.dueDates} onChange={(dueDates) => setGenSplitForm({ ...genSplitForm, dueDates })} />
                    <div className="space-y-1">
                      <Label className="text-xs">{e.splitReason}</Label>
                      <Input className="w-56" value={genSplitForm.reason} onChange={(ev) => setGenSplitForm({ ...genSplitForm, reason: ev.target.value })} />
                    </div>
                    <Button onClick={splitGeneration} disabled={genSplitBusy || !structYear || !structGrade}>{e.splitApply}</Button>
                  </div>
                  <p className="text-muted-foreground mt-1.5 text-xs">{e.splitGenerationHint}</p>
                </CardContent>
              </Card>
            )}
            <Select value={structYear} onValueChange={setStructYear}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {academicYears.map((y) => (
                  <SelectItem key={y.id} value={y.id}>
                    {locale === "ar" ? y.nameAr : y.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={structGrade} onValueChange={setStructGrade}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {gradeLevels.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {locale === "ar" ? g.nameAr : g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card className="py-0">
            <CardContent className="py-0">
              {structLoading ? (
                <p className="text-muted-foreground px-3 py-6 text-center text-sm">{t.common.loading}</p>
              ) : structures.length === 0 ? (
                <p className="text-muted-foreground px-3 py-6 text-center text-sm">{e.noStructures}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.feeType}</th>
                      <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.gradeLevel}</th>
                      <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.academicYear}</th>
                      <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.structureAmount}</th>
                      <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{t.common.status}</th>
                      <th className="w-20 px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {structures.map((s) => (
                      <tr key={s.id} className="hover:bg-muted/40 border-b last:border-0">
                        <td className="px-3 py-2.5">
                          <span className="font-mono text-xs" dir="ltr">{s.feeType.code}</span>
                          <span className="ms-2">{locale === "ar" ? s.feeType.nameAr : s.feeType.name}</span>
                        </td>
                        <td className="px-3 py-2.5">{locale === "ar" ? s.gradeLevel.nameAr : s.gradeLevel.name}</td>
                        <td className="px-3 py-2.5">{locale === "ar" ? s.academicYear.nameAr : s.academicYear.name}</td>
                        <td className="px-3 py-2.5">{formatMoney(s.amount, locale)}</td>
                        <td className="px-3 py-2.5">
                          <Badge variant={s.isActive ? "success" : "secondary"}>{s.isActive ? t.common.active : t.common.inactive}</Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          {canManage && (
                            <div className="flex gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                onClick={() => {
                                  setStructEdit(s)
                                  setStructForm({ academicYearId: s.academicYearId, gradeLevelId: s.gradeLevelId, feeTypeId: s.feeTypeId, amount: s.amount, isActive: s.isActive })
                                  setStructDialog(true)
                                }}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="text-destructive size-7" onClick={() => deleteStructure(s)}>
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* --------------------------- M5: the daily closing (finance only) */}
        {canManage && <ClosingsTab wallets={wallets} canApprove={canApprove} onSaved={loadAll} />}
        {/* ----------------------------------------------- refunds */}
        <TabsContent value="refunds" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Button onClick={openRefundDialog}>
                <Plus className="size-4" /> {e.newRefund}
              </Button>
            )}
            <Select value={refundStatus} onValueChange={setRefundStatus}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.common.all}</SelectItem>
                {Object.keys(REFUND_VARIANT).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card className="py-0">
            <CardContent className="py-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.receiptNo}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.student}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{f.invoiceNo}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.refundAmount}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.refundReason}</th>
                    <th className="text-muted-foreground px-3 py-2.5 text-start font-medium">{e.refundStatus}</th>
                    <th className="text-muted-foreground w-56 px-3 py-2.5 text-start font-medium">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {refunds
                    .filter((r) => refundStatus === "all" || r.status === refundStatus)
                    .map((r) => (
                      <tr key={r.id} className="hover:bg-muted/40 border-b last:border-0">
                        <td className="px-3 py-2.5 font-mono text-xs" dir="ltr">{r.payment.receiptNo}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium">{locale === "ar" && r.payment.studentNameAr ? r.payment.studentNameAr : r.payment.studentName}</div>
                          <div className="text-muted-foreground font-mono text-xs" dir="ltr">
                            {r.payment.studentNo}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs" dir="ltr">{r.payment.invoiceNo}</td>
                        <td className="px-3 py-2.5">{formatMoney(r.amount, locale)}</td>
                        <td className="text-muted-foreground max-w-48 truncate px-3 py-2.5" title={r.reason}>
                          {r.reason}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={REFUND_VARIANT[r.status] ?? "secondary"}>{r.status}</Badge>
                          {r.decidedBy && (
                            <div className="text-muted-foreground mt-1 text-xs">{r.decidedBy}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {/* S5: buttons only for the person who may use them —
                              the server refuses the others anyway. Approve and
                              reject need finance:approve; marking an approved
                              refund as paid stays a finance:manage action. */}
                          {r.status === "PENDING" && canApprove && (
                            <div className="flex flex-wrap gap-1">
                              <Button size="sm" variant="outline" onClick={() => approveRefund(r)}>
                                <Check className="size-3.5" /> {e.approveRefund}
                              </Button>
                              <Button size="sm" variant="outline" className="text-destructive" onClick={() => rejectRefund(r)}>
                                <X className="size-3.5" /> {e.rejectRefund}
                              </Button>
                            </div>
                          )}
                          {r.status === "APPROVED" && canManage && (
                            <div className="flex flex-wrap gap-1">
                              <Button size="sm" variant="outline" onClick={() => openPaidDialog(r)}>
                                <Banknote className="size-3.5" /> {e.markPaid}
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  {refunds.filter((r) => refundStatus === "all" || r.status === refundStatus).length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-muted-foreground px-3 py-6 text-center text-sm">
                        {t.common.noResults}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ------------------------------------------------ dialogs */}
      <Dialog open={feeDialog} onOpenChange={setFeeDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{f.addFeeType}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createFeeType} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{f.feeCode}</Label>
                <Input required dir="ltr" value={feeForm.code} onChange={(e) => setFeeForm({ ...feeForm, code: e.target.value.toUpperCase() })} />
              </div>
              <div className="space-y-1.5">
                <Label>{f.amount}</Label>
                <Input required type="number" min={0} dir="ltr" value={feeForm.amount} onChange={(e) => setFeeForm({ ...feeForm, amount: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label>{f.feeName}</Label>
                <Input required dir="ltr" value={feeForm.name} onChange={(e) => setFeeForm({ ...feeForm, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>{f.feeNameAr}</Label>
                <Input required dir="rtl" value={feeForm.nameAr} onChange={(e) => setFeeForm({ ...feeForm, nameAr: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{f.frequency}</Label>
              <Select value={feeForm.frequency} onValueChange={(v) => setFeeForm({ ...feeForm, frequency: v })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ONE_TIME">{f.oneTime}</SelectItem>
                  <SelectItem value="MONTHLY">{f.monthly}</SelectItem>
                  <SelectItem value="TERM">{f.perTerm}</SelectItem>
                  <SelectItem value="ANNUAL">{f.annual}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFeeDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={invoiceDialog} onOpenChange={setInvoiceDialog}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{f.addInvoice}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createInvoice} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{f.student}</Label>
                <Select value={invForm.studentId} onValueChange={(v) => setInvForm({ ...invForm, studentId: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.common.select} />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {students.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {locale === "ar" && s.fullNameAr ? s.fullNameAr : s.fullName} ({s.studentNo})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{f.dueDate}</Label>
                <Input type="date" dir="ltr" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} />
              </div>
            </div>

            {/* M1: which school year this invoice bills — the active year by
                default, clearable. Empty means the invoice counts for the
                year its issue date falls in. */}
            <div className="space-y-1.5">
              <Label>{f.schoolYear}</Label>
              <Select value={invForm.academicYearId} onValueChange={(v) => setInvForm({ ...invForm, academicYearId: v === "none" ? "" : v })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={f.noSchoolYear} />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  <SelectItem value="none">{f.noSchoolYear}</SelectItem>
                  {academicYears.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      {locale === "ar" ? y.nameAr : y.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>{f.items}</Label>
              {invForm.items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_70px_90px] gap-2">
                  <Input
                    required={idx === 0}
                    placeholder={f.itemDesc}
                    value={item.description}
                    onChange={(e) => {
                      const items = [...invForm.items]
                      items[idx] = { ...items[idx], description: e.target.value }
                      setInvForm({ ...invForm, items })
                    }}
                  />
                  <Input
                    type="number"
                    min={1}
                    dir="ltr"
                    value={item.quantity}
                    onChange={(e) => {
                      const items = [...invForm.items]
                      items[idx] = { ...items[idx], quantity: Number(e.target.value) }
                      setInvForm({ ...invForm, items })
                    }}
                  />
                  <Input
                    type="number"
                    min={0}
                    dir="ltr"
                    value={item.unitAmount}
                    onChange={(e) => {
                      const items = [...invForm.items]
                      items[idx] = { ...items[idx], unitAmount: Number(e.target.value) }
                      setInvForm({ ...invForm, items })
                    }}
                  />
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInvForm({ ...invForm, items: [...invForm.items, { description: "", quantity: 1, unitAmount: 0, feeTypeId: "" }] })}
              >
                <Plus className="size-3.5" /> {f.addItem}
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label>{f.discount}</Label>
              <Input type="number" min={0} dir="ltr" value={invForm.discount} onChange={(e) => setInvForm({ ...invForm, discount: Number(e.target.value) })} />
              {/* S5: a discounted invoice waits for another person's approval. */}
              {invForm.discount > 0 && (
                <>
                  <p className="text-muted-foreground text-xs">{e.discountReasonHint}</p>
                  <Input
                    required
                    placeholder={e.discountReason}
                    value={invForm.discountReason}
                    onChange={(e) => setInvForm({ ...invForm, discountReason: e.target.value })}
                  />
                </>
              )}
            </div>

            <div className="bg-muted rounded-md px-3 py-2 text-sm">
              {f.total}: <span className="font-display font-bold">{formatMoney(Math.max(0, invForm.items.reduce((s, i) => s + i.quantity * i.unitAmount, 0) - invForm.discount), locale)}</span>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInvoiceDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!payDialog} onOpenChange={(o) => !o && setPayDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{f.recordPayment}</DialogTitle>
            {payDialog && (
              <p className="text-muted-foreground text-xs">
                {payDialog.invoiceNo} · {f.balance}: {formatMoney(payDialog.balance, locale)}
              </p>
            )}
          </DialogHeader>
          <form onSubmit={recordPayment} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{f.amount}</Label>
                <Input required type="number" min={0.01} step="0.01" dir="ltr" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label>{f.paymentMethod}</Label>
                <Select value={payForm.method} onValueChange={(v) => setPayForm({ ...payForm, method: v, walletId: "" })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH">{f.cash}</SelectItem>
                    <SelectItem value="BANK_TRANSFER">{f.bankTransfer}</SelectItem>
                    <SelectItem value="CARD">{f.card}</SelectItem>
                    <SelectItem value="ONLINE">{f.online}</SelectItem>
                    {/* M2: wallet payments, from the school's own list. */}
                    <SelectItem value="WALLET">{f.wallet}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {/* M2: which school wallet the family sent the money to. */}
            {payForm.method === "WALLET" && (
              <div className="space-y-1.5">
                <Label>{f.wallet}</Label>
                <Select value={payForm.walletId} onValueChange={(v) => setPayForm({ ...payForm, walletId: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.common.select} />
                  </SelectTrigger>
                  <SelectContent>
                    {wallets.filter((w) => w.active).map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {locale === "ar" ? w.nameAr : w.name} ({w.number})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>
                {f.receiptNo}
                {payForm.method !== "WALLET" && payForm.method !== "BANK_TRANSFER" && (
                  <span className="text-muted-foreground"> ({t.common.optional})</span>
                )}
              </Label>
              <Input dir="ltr" value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayDialog(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={expenseDialog} onOpenChange={setExpenseDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{f.addExpense}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createExpense} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{f.expenseCategory}</Label>
                <Select value={expenseForm.category} onValueChange={(v) => setExpenseForm({ ...expenseForm, category: v })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SALARIES">{f.catSalaries}</SelectItem>
                    <SelectItem value="UTILITIES">{f.catUtilities}</SelectItem>
                    <SelectItem value="SUPPLIES">{f.catSupplies}</SelectItem>
                    <SelectItem value="MAINTENANCE">{f.catMaintenance}</SelectItem>
                    <SelectItem value="OTHER">{f.catOther}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{f.expenseAmount}</Label>
                <Input required type="number" min={0} dir="ltr" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: Number(e.target.value) })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{f.expenseDesc}</Label>
              <Input required value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>{f.expenseDate}</Label>
              <Input type="date" dir="ltr" value={expenseForm.spentAt} onChange={(e) => setExpenseForm({ ...expenseForm, spentAt: e.target.value })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setExpenseDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* receipt (printable) */}
      <Dialog open={!!receipt} onOpenChange={(o) => !o && setReceipt(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {f.receiptFor} {receipt?.invoice.invoiceNo}
            </DialogTitle>
          </DialogHeader>
          {receipt && (
            <div className="print-area space-y-3">
              <div className="text-center">
                <div className="font-display text-lg font-bold">{t.common.appName}</div>
                <div className="text-muted-foreground text-xs" dir="ltr">
                  {f.receiptNo}: {receipt.receiptNo}
                </div>
              </div>
              <div className="space-y-1 border-t pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{f.receivedFrom}</span>
                  <span className="font-medium">{locale === "ar" && receipt.invoice.studentNameAr ? receipt.invoice.studentNameAr : receipt.invoice.studentName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{f.invoiceNo}</span>
                  <span className="font-mono text-xs" dir="ltr">
                    {receipt.invoice.invoiceNo}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{f.amount}</span>
                  <span className="font-display font-bold">{formatMoney(receipt.amount, locale)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{f.paymentMethod}</span>
                  <span>{METHOD_LABELS[receipt.method] ?? receipt.method}</span>
                </div>
                {receipt.walletName && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{f.wallet}</span>
                    <span>{receipt.walletName}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t.common.date}</span>
                  <span>{formatDateTime(receipt.paidAt, locale)}</span>
                </div>
              </div>
              <Button variant="outline" className="w-full no-print" onClick={() => window.print()}>
                {t.common.print}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={structDialog} onOpenChange={setStructDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{e.newStructure}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitStructure} className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{e.academicYear}</Label>
                <Select
                  value={structForm.academicYearId}
                  onValueChange={(v) => setStructForm({ ...structForm, academicYearId: v })}
                  disabled={!!structEdit}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.common.select} />
                  </SelectTrigger>
                  <SelectContent>
                    {academicYears.map((y) => (
                      <SelectItem key={y.id} value={y.id}>
                        {locale === "ar" ? y.nameAr : y.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{e.gradeLevel}</Label>
                <Select
                  value={structForm.gradeLevelId}
                  onValueChange={(v) => setStructForm({ ...structForm, gradeLevelId: v })}
                  disabled={!!structEdit}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.common.select} />
                  </SelectTrigger>
                  <SelectContent>
                    {gradeLevels.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {locale === "ar" ? g.nameAr : g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{e.feeType}</Label>
                <Select
                  value={structForm.feeTypeId}
                  onValueChange={(v) => setStructForm({ ...structForm, feeTypeId: v })}
                  disabled={!!structEdit}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.common.select} />
                  </SelectTrigger>
                  <SelectContent>
                    {feeTypes.map((ft) => (
                      <SelectItem key={ft.id} value={ft.id}>
                        {ft.code} · {locale === "ar" ? ft.nameAr : ft.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{e.structureAmount}</Label>
                <Input
                  required
                  type="number"
                  min={0}
                  step="0.01"
                  dir="ltr"
                  value={structForm.amount}
                  onChange={(ev) => setStructForm({ ...structForm, amount: Number(ev.target.value) })}
                />
              </div>
            </div>
            {structEdit && (
              <label className="text-muted-foreground flex items-center gap-2 text-sm">
                <Checkbox checked={structForm.isActive} onCheckedChange={(v) => setStructForm({ ...structForm, isActive: v === true })} />
                {t.common.active}
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStructDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving || (!structEdit && (!structForm.academicYearId || !structForm.gradeLevelId || !structForm.feeTypeId))}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Fix task 1: who was skipped by generation, and why. */}
      <Dialog open={skipReport !== null} onOpenChange={(v) => !v && setSkipReport(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{e.skipReportTitle}</DialogTitle>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto text-sm" data-testid="skip-report">
            {skipReport?.map((s) => (
              <div key={s.studentId} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{locale === "ar" ? s.nameAr : s.name}</p>
                  <p className="text-muted-foreground font-mono text-xs" dir="ltr">
                    {s.studentNo}
                  </p>
                </div>
                <Badge variant="secondary" className="shrink-0">
                  {e.skipAllBilled}
                </Badge>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSkipReport(null)}>
              {t.common.close}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refundDialog} onOpenChange={setRefundDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{e.newRefund}</DialogTitle>
          </DialogHeader>
          <form onSubmit={createRefund} className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{e.refundPayment}</Label>
              <Select value={refundForm.paymentId} onValueChange={(v) => setRefundForm({ ...refundForm, paymentId: v, amount: 0 })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.common.select} />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {paymentOptions.map((pm) => (
                    <SelectItem key={pm.id} value={pm.id} disabled={refundableFor(pm.id) <= 0}>
                      {pm.receiptNo} · {pm.invoiceNo} · {locale === "ar" && pm.studentNameAr ? pm.studentNameAr : pm.studentName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{e.refundAmount}</Label>
                <Input
                  required
                  type="number"
                  min={0.01}
                  step="0.01"
                  dir="ltr"
                  value={refundForm.amount}
                  onChange={(ev) => setRefundForm({ ...refundForm, amount: Number(ev.target.value) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{f.balance}</Label>
                <div className="font-display px-1 py-2 text-sm font-bold">
                  {refundForm.paymentId ? formatMoney(refundableFor(refundForm.paymentId), locale) : "—"}
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{e.refundReason}</Label>
              <Input
                required
                minLength={3}
                maxLength={500}
                value={refundForm.reason}
                onChange={(ev) => setRefundForm({ ...refundForm, reason: ev.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRefundDialog(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={saving || !refundForm.paymentId}>
                {saving ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* M4: the split dialog — whole-number parts, the last takes the rest,
          dates go up; the owed never changes. */}
      <Dialog open={!!splitDialog} onOpenChange={(o) => !o && setSplitDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{e.splitInvoice}</DialogTitle>
          </DialogHeader>
          {splitDialog && (
            <div className="grid gap-3">
              <p className="text-muted-foreground text-sm">
                <span className="font-mono" dir="ltr">{splitDialog.invoiceNo}</span> · {formatMoney(splitDialog.balance, locale)}
                {splitDialog.instalments.length > 0 && <span className="block text-xs">{e.splitReplace}</span>}
              </p>
              {splitDialog.planReason && <p className="text-muted-foreground text-xs">{e.splitLastReason}: {splitDialog.planReason}</p>}
              <PlanDates dates={splitForm.dueDates} onChange={(dueDates) => setSplitForm({ ...splitForm, dueDates })} />
              <div className="space-y-1.5">
                <Label>{e.splitReason}</Label>
                <Input value={splitForm.reason} onChange={(ev) => setSplitForm({ ...splitForm, reason: ev.target.value })} placeholder={e.splitReason} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSplitDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={splitInvoice} disabled={saving}>{e.splitApply}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* M3: the "cancel this invoice" dialog — a credit note for everything
          not credited yet. The screen says what happens to money already
          paid. */}
      <Dialog open={!!cancelDialog} onOpenChange={(o) => !o && setCancelDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{e.cancelInvoice}</DialogTitle>
          </DialogHeader>
          {cancelDialog && (
            <div className="grid gap-3">
              <p className="text-muted-foreground text-sm">
                <span className="font-mono" dir="ltr">{cancelDialog.invoiceNo}</span> · {formatMoney(cancelDialog.total - cancelDialog.credited, locale)}
              </p>
              <Select value={creditWhole ? "whole" : "part"} onValueChange={(v) => setCreditWhole(v === "whole")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="whole">{e.creditWhole}</SelectItem>
                  <SelectItem value="part">{e.creditPart}</SelectItem>
                </SelectContent>
              </Select>
              {!creditWhole && (
                <div className="space-y-1.5">
                  <Label>{e.creditAmount}</Label>
                  <Input type="number" min={0.01} step="0.01" max={cancelDialog.total - cancelDialog.credited} dir="ltr" value={creditAmount} onChange={(ev) => setCreditAmount(ev.target.value)} />
                </div>
              )}
              <p className="rounded-md border bg-muted/30 p-3 text-sm">
                {creditWhole ? e.cancelAllText : e.creditPartText}
                {creditWhole && creditGiveBack === 0 && ` ${e.cancelThen}`}
                {creditGiveBack > 0 && (
                  <span className="mt-2 block font-medium">
                    {e.cancelGiveBack}: {formatMoney(creditGiveBack, locale)}
                    {creditWhole && <span className="mt-1 block text-xs font-normal">{e.cancelAfterGiveBack}</span>}
                  </span>
                )}
              </p>
              <div className="space-y-1.5">
                <Label>{e.creditReason}</Label>
                <Input value={cancelReason} onChange={(ev) => setCancelReason(ev.target.value)} placeholder={e.creditReason} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={cancelInvoice} disabled={saving} className="bg-destructive text-white hover:bg-destructive/90">
              {e.askCreditNote}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* M3: marking a refund as paid records the channel — and the family
          owes the amount again unless a credit note took it off. */}
      <Dialog open={!!paidDialog} onOpenChange={(o) => !o && setPaidDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{e.markPaid}</DialogTitle>
          </DialogHeader>
          {paidDialog && (
            <div className="grid gap-3">
              <p className="text-muted-foreground text-sm">
                <span className="font-mono" dir="ltr">{paidDialog.payment.receiptNo}</span> · {formatMoney(paidDialog.amount, locale)}
              </p>
              <p className="rounded-md border bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                {paidOwesAgain > 0 ? (
                  <>
                    {e.refundOwesAgain}: {formatMoney(paidOwesAgain, locale)}
                    <span className="mt-1 block text-xs">{e.refundOwesAgainHint}</span>
                  </>
                ) : (
                  e.refundOwesNothing
                )}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{f.paymentMethod}</Label>
                  <Select value={paidForm.method} onValueChange={(v) => setPaidForm({ ...paidForm, method: v, walletId: "" })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CASH">{f.cash}</SelectItem>
                      <SelectItem value="BANK_TRANSFER">{f.bankTransfer}</SelectItem>
                      <SelectItem value="WALLET">{f.wallet}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {paidForm.method === "WALLET" && (
                  <div className="space-y-1.5">
                    <Label>{f.wallet}</Label>
                    <Select value={paidForm.walletId} onValueChange={(v) => setPaidForm({ ...paidForm, walletId: v })}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t.common.select} />
                      </SelectTrigger>
                      <SelectContent>
                        {wallets.filter((w) => w.active).map((w) => (
                          <SelectItem key={w.id} value={w.id}>
                            {locale === "ar" ? w.nameAr : w.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>{f.receiptNo}</Label>
                <Input dir="ltr" value={paidForm.reference} onChange={(ev) => setPaidForm({ ...paidForm, reference: ev.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaidDialog(null)}>{t.common.cancel}</Button>
            <Button onClick={() => paidDialog && decideRefund(paidDialog, "PAID")} disabled={saving}>
              <Banknote className="size-4" /> {e.markPaid}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </div>
  )
}

const NEW_PLAN = { dueDates: ["", "", ""], reason: "" }

/** M4: how many parts, and the school's own date for each. Setting the first
 *  date fills the empty ones a month apart; every date can be changed. */
function PlanDates({ dates, onChange }: { dates: string[]; onChange: (dates: string[]) => void }) {
  const e = useT().financeExtra
  const resize = (count: number) => {
    const n = Math.min(12, Math.max(2, count || 2))
    const next = dates[0] ? monthlyDates(dates[0], n) : Array.from({ length: n }, () => "")
    onChange(next.map((d, i) => dates[i] || d))
  }
  const set = (index: number, value: string) => {
    const typed = dates.map((d, i) => (i === index ? value : d))
    const filled = index === 0 && value ? monthlyDates(value, dates.length) : typed
    onChange(typed.map((d, i) => d || filled[i]))
  }
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label className="text-xs">{e.splitCount}</Label>
        <Input type="number" min={2} max={12} dir="ltr" className="w-20" value={dates.length} onChange={(ev) => resize(Number(ev.target.value))} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {dates.map((d, i) => (
          <div key={i} className="space-y-1">
            <Label className="text-xs">{e.splitDue} {i + 1}</Label>
            <Input type="date" dir="ltr" value={d} onChange={(ev) => set(i, ev.target.value)} />
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// M5: the daily closing. The person counts first; the server claims the
// money and works out the expected sums and the differences. Counts
// families' payments and refunds only — not expenses, not the change money
// in the box.
// ---------------------------------------------------------------------------

interface ClosingLineView {
  id: string
  method: string
  walletName: string | null
  countPayments: number
  received: number
  givenBack: number
  expected: number
  counted: number | null
  difference: number | null
}

interface ClosingView {
  id: string
  closingNo: string
  from: string
  to: string
  status: string
  note: string | null
  sentBackReason: string | null
  closedBy: string | null
  confirmedBy: string | null
  confirmedAt: string | null
  lines: ClosingLineView[]
}

/** Exported for its test. */
export function ClosingsTab({ wallets, canApprove, onSaved }: { wallets: WalletOption[]; canApprove: boolean; onSaved: () => void }) {
  const t = useT()
  const e = t.financeExtra
  const { locale } = useLocale()
  const [items, setItems] = useState<ClosingView[]>([])
  const [waiting, setWaiting] = useState<CountChannel[]>([])
  const [older, setOlder] = useState<{ payments: number; received: number; refunds: number; givenBack: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ closingNo: string; lines: ClosingLineView[] } | null>(null)
  // The counted numbers per channel: cash, bank, card, online and each wallet.
  const [counted, setCounted] = useState<Record<string, string>>({})
  const [note, setNote] = useState("")
  const [recountId, setRecountId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<{ items: ClosingView[]; channels: CountChannel[]; older: { payments: number; received: number; refunds: number; givenBack: number } }>("/api/v1/finance/closings")
      setItems(data.items)
      setOlder(data.older)
      setWaiting(data.channels)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setLoading(false)
    }
  }, [t.common.errorGeneric])

  useEffect(() => {
    void load()
  }, [load])

  // What to count: the ways of payment that hold money now (the server names
  // them, without a sum), then cash, bank and the school's wallets. While
  // counting again, exactly what that closing holds.
  const recounted = recountId ? items.find((c) => c.id === recountId) : undefined
  const required: CountChannel[] = recounted ? recounted.lines.filter((l) => l.countPayments > 0 || l.givenBack > 0) : waiting
  const offered: CountChannel[] = recounted
    ? []
    : [{ method: "CASH", walletName: null }, { method: "BANK_TRANSFER", walletName: null }, ...wallets.filter((w) => w.active).map((w) => ({ method: "WALLET", walletName: w.name }))]
  const requiredKeys = new Set(required.map(channelKey))
  const channels = [...required, ...offered.filter((c) => !requiredKeys.has(channelKey(c)))]

  async function submitClosing(recountOf?: string) {
    const body = JSON.stringify(buildCountBody(channels, counted, note))
    setSaving(true)
    try {
      if (recountOf) {
        await apiRequest(`/api/v1/finance/closings/${recountOf}`, { method: "POST", body })
        toast.success(e.recountDone)
      } else {
        const res = await apiRequest<{ closingNo: string; lines: ClosingLineView[] }>("/api/v1/finance/closings", { method: "POST", body })
        setResult({ closingNo: res.closingNo, lines: res.lines })
        toast.success(e.closingDone)
      }
      setCounted({})
      setNote("")
      setRecountId(null)
      load()
      onSaved()
    } catch (err) {
      if (err instanceof ApiError && err.code === "COUNT_MISSING") {
        const missing = (err.details as { channels?: CountChannel[] } | undefined)?.channels ?? []
        toast.error(`${e.countMissing}: ${missing.map((c) => paymentMethodLabel(c.method, locale, c.walletName)).join(locale === "ar" ? "، " : ", ")}`)
        load()
      } else {
        toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
      }
    } finally {
      setSaving(false)
    }
  }

  // Sending back needs a reason, so it has its own small form.
  const [sendBackOf, setSendBackOf] = useState<ClosingView | null>(null)
  const [sendReason, setSendReason] = useState("")

  async function doDecide(closing: ClosingView, action: "CONFIRM" | "SEND_BACK", reason?: string) {
    setSaving(true)
    try {
      await apiRequest(`/api/v1/finance/closings/${closing.id}`, { method: "PATCH", body: JSON.stringify({ action, reason }) })
      toast.success(e.saved)
      setSendReason("")
      setSendBackOf(null)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  async function sendBack(closing: ClosingView, reason: string) {
    if (reason.trim().length < 3) {
      toast.error(e.sendBackNeedsReason)
      return
    }
    await doDecide(closing, "SEND_BACK", reason.trim())
  }

  const channelLabel = (c: CountChannel) => {
    const wallet = c.walletName ? wallets.find((w) => w.name === c.walletName) : undefined
    return paymentMethodLabel(c.method, locale, locale === "ar" && wallet ? wallet.nameAr : c.walletName)
  }

  const statusVariant = (st: string): "success" | "warning" | "info" => (st === "CONFIRMED" ? "success" : st === "SENT_BACK" ? "warning" : "info")

  return (
    <TabsContent value="closings" className="space-y-3">
      {/* The once-only note about money from before the very first closing. */}
      {older && older.payments > 0 && (
        <p className="rounded-md border bg-muted/30 p-3 text-sm">
          {e.olderMoney}: {older.payments} ({formatMoney(older.received, locale)}), {e.olderRefunds}: {older.refunds} ({formatMoney(older.givenBack, locale)})
        </p>
      )}
      <p className="text-muted-foreground text-xs">{e.closingScopeNote}</p>

      {/* The count form — the expected sums appear only in the server's
          answer, after the counted numbers are in. */}
      <Card className="py-0" data-testid="closing-form">
        <CardContent className="py-3">
          <div className="grid gap-2 sm:grid-cols-3">
            {channels.map((ch) => (
              <div key={channelKey(ch)} className="space-y-1">
                <Label className="text-xs">
                  {channelLabel(ch)}
                  {requiredKeys.has(channelKey(ch)) && <span className="text-destructive">*</span>}
                </Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  dir="ltr"
                  value={counted[channelKey(ch)] ?? ""}
                  onChange={(ev) => setCounted({ ...counted, [channelKey(ch)]: ev.target.value })}
                />
              </div>
            ))}
          </div>
          <p className="text-muted-foreground mt-1.5 text-xs">{recounted ? `${recounted.closingNo} · ` : ""}{e.countAllHint}</p>
          <div className="mt-2 space-y-1.5">
            <Label className="text-xs">{e.closingNote}</Label>
            <Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder={e.closingNoteHint} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button onClick={() => submitClosing(recountId ?? undefined)} disabled={saving}>
              {recountId ? e.recountApply : e.closeTheDay}
            </Button>
            {recountId && (
              <Button variant="outline" onClick={() => { setRecountId(null); setCounted({}); setNote("") }}>
                {t.common.cancel}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* The server's answer for the newest closing. */}
      {result && (
        <Card className="py-0">
          <CardHeader>
            <CardTitle className="text-base">{e.closingResult}: {result.closingNo}</CardTitle>
          </CardHeader>
          <CardContent className="py-0">
            <ClosingLinesTable lines={result.lines} />
          </CardContent>
        </Card>
      )}

      <Card className="py-0">
        <CardContent className="py-0">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-sm font-medium">{e.tabClosings}</span>
            {/* A file download, not a page navigation — eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <Button asChild variant="ghost" size="sm">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/api/v1/finance/closings?format=csv">CSV</a>
            </Button>
          </div>
          {loading ? (
            <p className="text-muted-foreground px-3 pb-3 text-sm">…</p>
          ) : items.length === 0 ? (
            <p className="text-muted-foreground px-3 pb-3 text-sm">{t.common.noResults}</p>
          ) : (
            <div className="space-y-3 px-3 pb-3">
              {items.map((c) => (
                <div key={c.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs" dir="ltr">{c.closingNo}</span>
                      <div className="text-muted-foreground text-xs">
                        {formatDateTime(c.from, locale)} → {formatDateTime(c.to, locale)}
                        {c.closedBy ? ` · ${c.closedBy}` : ""}
                        {c.confirmedBy ? ` · ${e.confirmedBy}: ${c.confirmedBy}` : ""}
                      </div>
                      {c.note && <div className="text-muted-foreground mt-0.5 max-w-80 truncate text-xs" title={c.note}>{c.note}</div>}
                      {c.sentBackReason && <div className="text-muted-foreground mt-0.5 max-w-80 truncate text-xs" title={c.sentBackReason}>{e.sendBackReason}: {c.sentBackReason}</div>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant={statusVariant(c.status)}>{c.status === "CONFIRMED" ? e.closingConfirmed : c.status === "SENT_BACK" ? e.closingSentBack : e.closingWaiting}</Badge>
                      <Button asChild variant="ghost" size="sm">
                        <a href={`/admin/print/closing/${c.id}`}>
                          <Printer className="size-3.5" /> {t.printDocs.print}
                        </a>
                      </Button>
                      {canApprove && c.status === "OPEN" && c.closedBy !== null && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => void doDecide(c, "CONFIRM")}>
                            <Check className="size-3.5" /> {e.confirmClosing}
                          </Button>
                          <Button size="sm" variant="outline" className="text-destructive" onClick={() => { setSendReason(""); setSendBackOf(c) }}>
                            <X className="size-3.5" /> {e.sendBack}
                          </Button>
                        </>
                      )}
                      {c.status === "SENT_BACK" && (
                        <Button size="sm" variant="outline" onClick={() => { setRecountId(c.id); setCounted({}); window.scrollTo({ top: 0, behavior: "smooth" }) }}>
                          <Banknote className="size-3.5" /> {e.recount}
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2">
                    <ClosingLinesTable lines={c.lines} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog open={!!sendBackOf} onOpenChange={(o) => !o && setSendBackOf(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{e.sendBack}</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground text-sm">
            <span className="font-mono" dir="ltr">{sendBackOf?.closingNo}</span> · {e.sendBackText}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="closing-send-back">{e.sendBackReason}</Label>
            <Input id="closing-send-back" value={sendReason} onChange={(ev) => setSendReason(ev.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSendBackOf(null)}>{t.common.cancel}</Button>
            <Button onClick={() => sendBackOf && sendBack(sendBackOf, sendReason)} disabled={saving}>{e.sendBack}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TabsContent>
  )
}

function ClosingLinesTable({ lines }: { lines: ClosingLineView[] }) {
  const { locale } = useLocale()
  const t = useT()
  const f = t.finance
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b">
          <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{f.paymentMethod}</th>
          <th className="text-muted-foreground px-2 py-1.5 text-start font-medium">{t.finance.paymentRecorded}</th>
          <th className="text-muted-foreground px-2 py-1.5 text-end font-medium">{e2(t).receivedCol}</th>
          <th className="text-muted-foreground px-2 py-1.5 text-end font-medium">{e2(t).givenBackCol}</th>
          <th className="text-muted-foreground px-2 py-1.5 text-end font-medium">{e2(t).expected}</th>
          <th className="text-muted-foreground px-2 py-1.5 text-end font-medium">{e2(t).counted}</th>
          <th className="text-muted-foreground px-2 py-1.5 text-end font-medium">{e2(t).difference}</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id + l.method + (l.walletName ?? "")} className="border-b last:border-0">
            <td className="px-2 py-1.5">{paymentMethodLabel(l.method, locale, l.walletName)}</td>
            <td className="px-2 py-1.5">{l.countPayments}</td>
            <td className="px-2 py-1.5 text-end" dir="ltr">{formatMoney(l.received, locale)}</td>
            <td className="px-2 py-1.5 text-end" dir="ltr">{formatMoney(l.givenBack, locale)}</td>
            <td className="px-2 py-1.5 text-end" dir="ltr">{formatMoney(l.expected, locale)}</td>
            <td className="px-2 py-1.5 text-end" dir="ltr">{l.counted === null ? "—" : formatMoney(l.counted, locale)}</td>
            <td className={`px-2 py-1.5 text-end ${l.difference !== null && l.difference !== 0 ? "font-semibold text-destructive" : ""}`} dir="ltr">
              {l.difference === null ? "—" : formatMoney(l.difference, locale)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function e2(t: ReturnType<typeof useT>) {
  return t.financeExtra
}
