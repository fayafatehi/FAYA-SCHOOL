// Library helpers: overdue fine computation and loan status resolution.

const MS_PER_DAY = 86_400_000

/**
 * Fine for a loan returned at `returnedAt`: full days overdue (floored,
 * clamped at 0) times `finePerDay`, rounded to 2 decimals.
 */
export function computeFine(dueAt: Date, returnedAt: Date, finePerDay = 1): number {
  const daysOverdue = Math.floor((returnedAt.getTime() - dueAt.getTime()) / MS_PER_DAY)
  const days = Math.max(0, daysOverdue)
  return Math.round(days * finePerDay * 100) / 100
}

/** RETURNED wins; otherwise past `dueAt` means OVERDUE, else still ACTIVE. */
export function loanStatus(loan: { returnedAt: Date | null; dueAt: Date }): "RETURNED" | "OVERDUE" | "ACTIVE" {
  if (loan.returnedAt) return "RETURNED"
  return loan.dueAt.getTime() < Date.now() ? "OVERDUE" : "ACTIVE"
}
