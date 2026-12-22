// Pure finance helpers shared by API routes and UI.
// All monetary results are rounded to 2 decimals; outstanding and refundable
// amounts are clamped at 0 to tolerate over-payment / over-refund data.

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100
}

export function invoiceOutstanding(invoice: { total: number; paid: number }): number {
  return round2(Math.max(0, invoice.total - invoice.paid))
}

export function refundsTotalForPayment(payment: { amount: number; refunds: { amount: number; status: string }[] }): number {
  const total = payment.refunds
    .filter((r) => r.status === "APPROVED" || r.status === "PAID")
    .reduce((sum, r) => sum + r.amount, 0)
  return round2(Math.min(Math.max(0, total), payment.amount))
}

export function maxRefundable(payment: { amount: number; refunds: { amount: number; status: string }[] }): number {
  return round2(Math.max(0, payment.amount - refundsTotalForPayment(payment)))
}
