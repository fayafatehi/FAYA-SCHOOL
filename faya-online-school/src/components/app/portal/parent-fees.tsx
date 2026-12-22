"use client"

import { Badge } from "@/components/ui/badge"
import { DataTable } from "@/components/app/data-table"
import { loadJson, PortalEmpty, PortalError, PortalLoading, PortalSection } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDate, formatDateTime } from "@/lib/utils"
import {
  invoiceStatusInfo,
  listOf,
  moneyOrDash,
  useKeyedResource,
  type ChildSummary,
  type FeeInvoice,
  type FeePayment,
} from "@/components/app/portal/parent-shared"

interface FeesResponse {
  child?: { studentId?: string; fullName?: string | null; fullNameAr?: string | null }
  invoices?: FeeInvoice[]
  payments?: FeePayment[]
}

/**
 * Fees tab: invoice statement (total / paid / balance / status) + recorded
 * payments for MY selected child. Read-only.
 */
export function ParentFees({ child }: { child: ChildSummary }) {
  const t = useT()
  const { locale } = useLocale()
  const studentId = child.studentId

  const fees = useKeyedResource<FeesResponse | null>(studentId, async () => {
    const data = await loadJson<FeesResponse>(`/api/v1/portal/fees?studentId=${encodeURIComponent(studentId)}`)
    return data ?? null
  })

  const invoices: FeeInvoice[] = listOf<FeeInvoice>(fees.data?.invoices)
  const payments: FeePayment[] = listOf<FeePayment>(fees.data?.payments)

  return (
    <div className="space-y-4" data-testid="parent-fees">
      <PortalSection
        title={`${t.feesPortal.invoices} — ${locale === "ar" ? child.fullNameAr ?? child.fullName ?? "—" : child.fullName ?? "—"}`}
      >
        {fees.loading ? (
          <PortalLoading rows={3} />
        ) : fees.error ? (
          <PortalError message={fees.error} onRetry={fees.refetch} />
        ) : invoices.length === 0 ? (
          <PortalEmpty title={t.feesPortal.noInvoices} />
        ) : (
          <DataTable<FeeInvoice>
            rows={invoices}
            empty={t.feesPortal.noInvoices}
            columns={[
              {
                key: "invoiceNo",
                header: t.feesPortal.invoiceNo,
                render: (inv) => (
                  <span className="font-mono text-xs" dir="ltr">
                    {inv.invoiceNo ?? inv.title ?? "—"}
                  </span>
                ),
              },
              { key: "issueDate", header: t.feesPortal.issued, render: (inv) => <span dir="ltr">{formatDate(inv.issueDate, locale)}</span> },
              {
                key: "total",
                header: t.feesPortal.amount,
                render: (inv) => (
                  <span dir="ltr" className="font-medium">
                    {moneyOrDash(inv.total, locale)}
                  </span>
                ),
              },
              {
                key: "paid",
                header: t.feesPortal.paidAmount,
                render: (inv) => (
                  <span dir="ltr">{moneyOrDash(inv.paid, locale)}</span>
                ),
              },
              {
                key: "balance",
                header: t.feesPortal.balance,
                render: (inv) => {
                  const total = typeof inv.total === "number" ? inv.total : null
                  const paid = typeof inv.paid === "number" ? inv.paid : null
                  const balance = total !== null && paid !== null ? total - paid : null
                  return (
                    <span dir="ltr" className={balance !== null && balance > 0 ? "text-destructive font-medium" : "text-emerald-600 dark:text-emerald-400"}>
                      {moneyOrDash(balance, locale)}
                    </span>
                  )
                },
              },
              {
                key: "status",
                header: t.common.status,
                render: (inv) => {
                  const s = invoiceStatusInfo(t, inv.status)
                  return <Badge variant={s.variant === "default" ? "secondary" : s.variant}>{s.label}</Badge>
                },
              },
            ]}
          />
        )}
      </PortalSection>

      <PortalSection title={t.feesPortal.payments}>
        {fees.loading ? (
          <PortalLoading rows={2} />
        ) : fees.error ? (
          <PortalError message={fees.error} onRetry={fees.refetch} />
        ) : payments.length === 0 ? (
          <PortalEmpty title={t.feesPortal.noPayments} />
        ) : (
          <div className="space-y-2">
            {payments.map((p, i) => (
              <div key={p.id ?? i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <div className="min-w-0">
                  <div className="font-medium" dir="ltr">
                    {moneyOrDash(p.amount, locale)}
                  </div>
                  <div className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-2 text-xs">
                    <span>
                      {t.feesPortal.paymentDate}: <span dir="ltr">{formatDateTime(p.createdAt, locale)}</span>
                    </span>
                    {p.method && (
                      <span>
                        {t.feesPortal.method}: {p.method}
                      </span>
                    )}
                  </div>
                </div>
                {p.reference && (
                  <span className="text-muted-foreground font-mono text-xs" dir="ltr">
                    {p.reference}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </PortalSection>
    </div>
  )
}
