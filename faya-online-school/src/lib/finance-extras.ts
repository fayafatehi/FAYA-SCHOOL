// Pure finance helpers shared by API routes and UI.
// All monetary results are rounded to 2 decimals; outstanding and refundable
// amounts are clamped at 0 to tolerate over-payment / over-refund data.

import { owedOf } from "./invoice-money"

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100
}

/**
 * Money rule: an amount the app receives never carries more than two
 * decimals — such a request is refused with 422. The tolerance absorbs the
 * float dust of sums like 0.01 + 0.02 (0.030000000000000002 is two decimals),
 * while 33.333 (scaled 3333.3) is genuinely off and refused.
 */
export function moreThanTwoDecimals(v: number): boolean {
  if (!Number.isFinite(v)) return true
  const scaled = v * 100
  return Math.abs(scaled - Math.round(scaled)) > 1e-6
}

/**
 * M3: what an invoice is owed comes from the ONE rule in invoice-money.ts —
 * credited (credit notes) and refunded (money given back) join the old
 * total-minus-paid. Callers that have no credit data yet omit the fields.
 */
export function invoiceOutstanding(invoice: { total: number; paid: number; credited?: number; refunded?: number }): number {
  return owedOf({ total: invoice.total, paid: invoice.paid, credited: invoice.credited ?? 0, refunded: invoice.refunded ?? 0 })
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

export interface FeeTargetSplit {
  /** Students with at least one unbilled structure fee, with the missing fee-type ids in structure order. */
  targets: { studentId: string; missingFeeTypeIds: string[] }[]
  /** Students for whom every structure fee is already billed — nothing left to charge. */
  skippedStudentIds: string[]
}

/**
 * Splits students by which structure fees they are still missing (task 1 of
 * the fix list): a student whose invoices already cover part of the grade's
 * structures is still billed — for the missing fees only — instead of being
 * skipped wholesale. Only students covered for every structure fee are
 * skipped. Fee types keep their structure order.
 */
export function splitMissingFees(
  structureFeeTypeIds: string[],
  students: { studentId: string }[],
  coveredByStudent: Map<string, Set<string>>,
): FeeTargetSplit {
  const targets: FeeTargetSplit["targets"] = []
  const skippedStudentIds: string[] = []
  for (const { studentId } of students) {
    const covered = coveredByStudent.get(studentId)
    const missing = structureFeeTypeIds.filter((ft) => !covered?.has(ft))
    if (missing.length === 0) skippedStudentIds.push(studentId)
    else targets.push({ studentId, missingFeeTypeIds: missing })
  }
  return { targets, skippedStudentIds }
}

/**
 * R7: there is NO card-gateway integration code in the app yet. A gateway
 * address and an API key saved in the settings are not enough to charge a
 * card — only real charge/refund code is. While this constant is false the
 * Card option is hidden and card intents are refused, whatever the settings
 * say. Flip it to true only when the HTTP gateway code actually exists; the
 * settings screen keeps working either way.
 */
export const CARD_GATEWAY_IMPLEMENTED = false

/**
 * A "real" card gateway is connected only when the finance.gateway setting
 * selects the HTTP provider AND carries a gateway URL and an API key (fix
 * task 3): bank details alone (MANUAL) never enable card payments. R7: even
 * a full HTTP configuration stays disabled until card-gateway code exists
 * (CARD_GATEWAY_IMPLEMENTED).
 */
export function isRealGatewayConnected(cfg: {
  provider?: string | null
  gatewayUrl?: string | null
  apiKey?: string | null
} | null | undefined): boolean {
  if (!CARD_GATEWAY_IMPLEMENTED) return false
  if (!cfg) return false
  return cfg.provider === "HTTP" && !!cfg.gatewayUrl && !!cfg.apiKey
}
