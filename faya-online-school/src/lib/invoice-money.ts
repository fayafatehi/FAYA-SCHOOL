// M3: ONE rule for what an invoice is owed. Every place that used to write
// "total - paid" or decide a status itself goes through this file, so two
// screens can never disagree about money.
//
//   net paid    = paid - refunded
//   owed        = max(0, total - credited - net paid)
//   to give back = max(0, net paid - (total - credited))
//   status: DRAFT stays DRAFT; CANCELLED when credit notes took the whole
//   total and net paid = 0; PAID when owed = 0 (an invoice whose discount is
//   the whole amount is settled, not cancelled); PARTIALLY_PAID when something was paid or
//   credited; otherwise ISSUED.
//
// Amounts stay Float; every result goes through round2 and comparisons use
// the 0.001 tolerance the money code already speaks.
import { round2 } from "./finance-extras"

export const MONEY_TOLERANCE = 0.001

/** The row the rule reads: the invoice's stored numbers. */
export interface InvoiceMoneyRow {
  total: number
  paid: number
  credited: number
  refunded: number
}

/** paid − refunded: what the family actually paid and kept. */
export function netPaidOf(row: InvoiceMoneyRow): number {
  return round2(row.paid - row.refunded)
}

/** What the family still owes after credit notes and money given back. */
export function owedOf(row: InvoiceMoneyRow): number {
  return round2(Math.max(0, row.total - row.credited - netPaidOf(row)))
}

/** What the school must give back (money held beyond the credited total). */
export function toGiveBackOf(row: InvoiceMoneyRow): number {
  return round2(Math.max(0, netPaidOf(row) - (row.total - row.credited)))
}

function closeEnough(a: number, b: number): boolean {
  return Math.abs(a - b) <= MONEY_TOLERANCE
}

/**
 * Credit notes took the whole invoice back. An invoice that never asked for
 * money (a discount of the whole amount) is NOT one: it still bills its fee.
 */
export function fullyCredited(row: { total: number; credited: number }): boolean {
  return row.credited > MONEY_TOLERANCE && row.credited >= row.total - MONEY_TOLERANCE
}

/**
 * What the family owes once `amount` was given back: money that the school
 * holds beyond the bill goes first, only the rest is owed again.
 */
export function owedAfterRefund(now: { owed: number; toGiveBack: number }, amount: number): number {
  return round2(Math.max(0, now.owed + amount - now.toGiveBack))
}

/**
 * The invoice exactly as it was read, for the where of a conditional update:
 * a payment, a credit note and a refund at the same moment all lose cleanly
 * to whoever moved one of these numbers first.
 */
export function unchanged(row: InvoiceMoneyRow & { id: string; status: string }) {
  return { id: row.id, status: row.status, total: row.total, paid: row.paid, credited: row.credited, refunded: row.refunded }
}

/**
 * The invoice's status by the rule. The stored status stays untouched until
 * an event (payment, refund marked paid, credit note approval) recomputes it;
 * DRAFT never moves here — only its own approval route decides a DRAFT.
 */
export function invoiceStatusOf(row: InvoiceMoneyRow & { status?: string }): string {
  if (row.status === "DRAFT") return "DRAFT"
  const net = netPaidOf(row)
  if (fullyCredited(row) && closeEnough(net, 0)) return "CANCELLED"
  if (owedOf(row) <= MONEY_TOLERANCE) return "PAID"
  if (net > MONEY_TOLERANCE || row.credited > MONEY_TOLERANCE) return "PARTIALLY_PAID"
  return "ISSUED"
}

/**
 * The moves for one invoice, worked out in one place: callers read the row
 * again inside their transaction and write the new numbers with a conditional
 * updateMany (the old values in the where).
 */
export function invoiceMoneyOf(row: InvoiceMoneyRow & { status?: string }): {
  netPaid: number
  owed: number
  toGiveBack: number
  status: string
} {
  return {
    netPaid: netPaidOf(row),
    owed: owedOf(row),
    toGiveBack: toGiveBackOf(row),
    status: invoiceStatusOf(row),
  }
}
