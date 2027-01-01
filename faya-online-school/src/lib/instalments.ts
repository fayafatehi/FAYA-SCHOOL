// M4: instalments. A plan holds 2 to 12 parts whose sum is EXACTLY the
// invoice's total; the system splits in whole numbers and the last part
// takes the rest; the dates go up. What is PAID of a part is NEVER stored —
// it is worked out here from the invoice's numbers: net paid fills the
// oldest part first, credit notes take away from the LAST part backwards.
// This file sits beside the money rule in src/lib/invoice-money.ts and uses
// its numbers, so a screen can never disagree with another about a part.
import { round2 } from "./finance-extras"
import { netPaidOf, owedOf, MONEY_TOLERANCE, type InvoiceMoneyRow } from "./invoice-money"

export const INSTALMENTS_MIN = 2
export const INSTALMENTS_MAX = 12

export interface InstalmentRow {
  number: number
  dueDate: Date
  amount: number
}

/** One part as the family and the finance office see it: what it still holds. */
export interface InstalmentState extends InstalmentRow {
  /** The part's amount after credit notes took their share off it. */
  effectiveAmount: number
  /** Net paid that landed on this part (worked out, never stored). */
  paidAmount: number
  /** What is still open on this part. */
  openAmount: number
}

/**
 * The system split: whole numbers per part, the LAST part takes the rest, so
 * the parts sum to exactly the total. 100000 in 3 parts → 33333 + 33333 +
 * 33334.
 */
export function splitTotal(total: number, count: number): number[] {
  const base = Math.floor(round2(total) / count)
  const parts = Array.from({ length: count }, () => base)
  parts[count - 1] = round2(round2(total) - base * (count - 1))
  return parts
}

/**
 * The plan dates go up: the first part at firstDueDate, every following one
 * intervalDays later (30 by default — monthly-ish without calendar tricks).
 */
export function planDates(count: number, firstDueDate: Date, intervalDays = 30): Date[] {
  return Array.from({ length: count }, (_, i) => new Date(firstDueDate.getTime() + i * intervalDays * 24 * 60 * 60_000))
}

/** A date typed in a form, as midnight UTC of that day; null when it is none. */
export function planDate(value: string): Date | null {
  const date = new Date(value)
  return isNaN(date.getTime()) ? null : date
}

/**
 * The dates of a plan: the school's own date for every part, or the first
 * date and a step in days. Returns what is wrong as a text.
 */
export function datesOf(plan: { count: number; dueDates?: string[]; firstDueDate?: string; intervalDays?: number }): Date[] | string {
  if (plan.dueDates) {
    if (plan.dueDates.length !== plan.count) return "Every instalment needs its own due date"
    const dates = plan.dueDates.map(planDate)
    return dates.some((d) => d === null) ? "Invalid due date" : (dates as Date[])
  }
  const first = plan.firstDueDate ? planDate(plan.firstDueDate) : null
  return first ? planDates(plan.count, first, plan.intervalDays) : "Invalid first due date"
}

/** Validates a replacement plan's shape before it is written. */
export function validatePlan(parts: { amount: number; dueDate: Date }[], total: number): string | null {
  if (parts.length < INSTALMENTS_MIN || parts.length > INSTALMENTS_MAX) {
    return `An invoice carries ${INSTALMENTS_MIN} to ${INSTALMENTS_MAX} instalments`
  }
  if (parts.some((p) => p.amount <= MONEY_TOLERANCE)) {
    return "The amount is too small for this many instalments"
  }
  const sum = round2(parts.reduce((s, p) => s + p.amount, 0))
  if (Math.abs(sum - total) > MONEY_TOLERANCE) {
    return "The instalments must sum to exactly the invoice's total"
  }
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].dueDate.getTime() <= parts[i - 1].dueDate.getTime()) {
      return "The instalment dates must go up"
    }
  }
  return null
}

/**
 * Works the parts out for one invoice. Nothing here is stored: the numbers
 * come from the invoice row (the rule in invoice-money.ts) and the stored
 * plan; a part's open amount follows the net paid (oldest first) after the
 * credit notes (from the last backwards).
 */
export function instalmentStates(invoice: InvoiceMoneyRow, plan: InstalmentRow[]): InstalmentState[] {
  const ordered = [...plan].sort((a, b) => a.number - b.number)
  // Credit notes take away from the LAST part backwards: the family keeps
  // the early parts as they were and the tail of the plan shrinks first.
  let creditLeft = round2(invoice.credited)
  const effective = ordered.map((p) => ({ ...p }))
  for (let i = effective.length - 1; i >= 0 && creditLeft > MONEY_TOLERANCE; i--) {
    const take = Math.min(effective[i].amount, creditLeft)
    effective[i].amount = round2(effective[i].amount - take)
    creditLeft = round2(creditLeft - take)
  }
  // Net paid fills the OLDEST part first.
  let paidLeft = netPaidOf(invoice)
  const states: InstalmentState[] = effective.map((p) => {
    const fill = Math.min(p.amount, paidLeft)
    paidLeft = round2(paidLeft - fill)
    return {
      number: p.number,
      dueDate: p.dueDate,
      amount: p.amount,
      effectiveAmount: round2(p.amount),
      paidAmount: round2(fill),
      openAmount: round2(p.amount - fill),
    }
  })
  return states
}

/**
 * Worked-out fields for an invoice: the overdue part and the next due part.
 * An invoice without a plan is one part with the invoice's own due date.
 */
export function invoiceInstalmentView(
  invoice: InvoiceMoneyRow & { dueDate?: Date | null },
  plan: InstalmentRow[],
  dayStart: Date,
): {
  states: InstalmentState[]
  overdueAmount: number
  nextDueDate: Date | null
  nextDueAmount: number
} {
  const states = instalmentStates(invoice, plan)
  if (plan.length === 0) {
    const owed = owedOf(invoice)
    const due = owed > MONEY_TOLERANCE ? (invoice.dueDate ?? null) : null
    return {
      states,
      overdueAmount: due && due.getTime() < dayStart.getTime() ? owed : 0,
      nextDueDate: due,
      nextDueAmount: due ? owed : 0,
    }
  }
  // A day begins in the school's time zone: a part whose date is before the
  // start of today is overdue while it still holds money.
  const overdue = states.filter((s) => s.openAmount > MONEY_TOLERANCE && s.dueDate.getTime() < dayStart.getTime())
  const next = states.find((s) => s.openAmount > MONEY_TOLERANCE)
  return {
    states,
    overdueAmount: round2(overdue.reduce((sum, s) => sum + s.openAmount, 0)),
    nextDueDate: next?.dueDate ?? null,
    nextDueAmount: next?.openAmount ?? 0,
  }
}
