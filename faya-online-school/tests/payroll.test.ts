// Phase 7 payroll helpers: net computation, rounding, month validation and
// default allowances.
import { computeNet, defaultAllowances, isPayrollRunLocked, isValidMonth, round2 } from "@/lib/payroll"

describe("round2", () => {
  it("rounds to two decimal places past binary float error", () => {
    expect(round2(1.005)).toBe(1.01)
    expect(round2(2.675)).toBe(2.68)
    expect(round2(1234.567)).toBe(1234.57)
  })

  it("leaves exact values untouched", () => {
    expect(round2(10)).toBe(10)
    expect(round2(1050.25)).toBe(1050.25)
    expect(round2(0)).toBe(0)
  })
})

describe("computeNet", () => {
  it("adds allowances and subtracts deductions", () => {
    expect(computeNet(1000, 100, 50)).toBe(1050)
    expect(computeNet(1000, 0, 0)).toBe(1000)
  })

  it("rounds the result to two decimals", () => {
    expect(computeNet(1000.005, 0.005, 0)).toBe(1000.01)
  })

  it("clamps negative results at zero", () => {
    expect(computeNet(100, 0, 200)).toBe(0)
    expect(computeNet(0, 0, 1)).toBe(0)
    expect(computeNet(50.5, 0, 50.51)).toBe(0)
  })
})

describe("isValidMonth", () => {
  it("accepts YYYY-MM months from 01 to 12", () => {
    expect(isValidMonth("2026-01")).toBe(true)
    expect(isValidMonth("2026-12")).toBe(true)
    expect(isValidMonth("1999-07")).toBe(true)
  })

  it("rejects malformed or out-of-range months", () => {
    expect(isValidMonth("2026-13")).toBe(false)
    expect(isValidMonth("2026-00")).toBe(false)
    expect(isValidMonth("2026-1")).toBe(false)
    expect(isValidMonth("2026/01")).toBe(false)
    expect(isValidMonth("26-01")).toBe(false)
    expect(isValidMonth("202601")).toBe(false)
    expect(isValidMonth("2026-")).toBe(false)
    expect(isValidMonth("")).toBe(false)
  })
})

describe("defaultAllowances", () => {
  it("returns 10% of basic, rounded", () => {
    expect(defaultAllowances(1000)).toBe(100)
    expect(defaultAllowances(1234)).toBe(123.4)
    expect(defaultAllowances(555.55)).toBe(55.56)
  })

  it("handles zero and small basics", () => {
    expect(defaultAllowances(0)).toBe(0)
    expect(defaultAllowances(0.05)).toBe(0.01)
  })
})

describe("isPayrollRunLocked", () => {
  it("locks processed runs", () => {
    expect(isPayrollRunLocked("PROCESSED")).toBe(true)
  })

  it("leaves draft runs editable", () => {
    expect(isPayrollRunLocked("DRAFT")).toBe(false)
  })

  it("treats unknown statuses as unlocked (fail-open at the UI, enforced at the API)", () => {
    expect(isPayrollRunLocked("SOMETHING_ELSE")).toBe(false)
  })
})
