// Pure payroll helpers (Phase 7 HR & Payroll). No Prisma / no side effects so
// they stay unit-testable in isolation (see tests/payroll.test.ts).

/** Round to 2 decimal places, nudging past binary float error (1.005 -> 1.01). */
export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100
}

/**
 * Net pay = basic + allowances - deductions, rounded to 2 decimals and
 * clamped at 0 so a payroll run can never produce a negative payslip.
 */
export function computeNet(basic: number, allowances: number, deductions: number): number {
  const net = round2(basic + allowances - deductions)
  return net < 0 ? 0 : net
}

/** Payroll months are stored as "2026-01" strings (PayrollRun.month format). */
export function isValidMonth(m: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
}

/** Default allowances when a run is created: 10% of basic, rounded. */
export function defaultAllowances(basic: number): number {
  return round2(basic * 0.1)
}

/**
 * A PROCESSED payroll run is locked: its payslips can no longer be adjusted
 * or added (fix task 2 — figures become immutable once the run is
 * processed; DELETE of the run is already DRAFT-only).
 */
export function isPayrollRunLocked(status: string): boolean {
  return status === "PROCESSED"
}
