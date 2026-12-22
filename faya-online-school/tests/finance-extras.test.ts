// Finance extras helpers: rounding, outstanding balance and refundable caps.
import { invoiceOutstanding, maxRefundable, refundsTotalForPayment, round2 } from "@/lib/finance-extras"

describe("round2", () => {
  it("rounds to two decimals", () => {
    expect(round2(10.129)).toBe(10.13)
    expect(round2(10.125)).toBeCloseTo(10.13, 5)
    expect(round2(1.999)).toBe(2)
    expect(round2(5)).toBe(5)
  })

  it("avoids float drift", () => {
    expect(round2(0.1 + 0.2)).toBe(0.3)
    expect(round2(100.665)).toBeCloseTo(100.67, 2)
  })
})

describe("invoiceOutstanding", () => {
  it("returns the unpaid remainder", () => {
    expect(invoiceOutstanding({ total: 1000, paid: 400 })).toBe(600)
    expect(invoiceOutstanding({ total: 999.99, paid: 0.99 })).toBe(999)
  })

  it("is zero for fully paid invoices", () => {
    expect(invoiceOutstanding({ total: 500, paid: 500 })).toBe(0)
  })

  it("clamps over-paid invoices at zero", () => {
    expect(invoiceOutstanding({ total: 300, paid: 350 })).toBe(0)
  })
})

describe("refundsTotalForPayment", () => {
  const payment = { amount: 500, refunds: [] as { amount: number; status: string }[] }

  it("sums only APPROVED and PAID refunds", () => {
    const result = refundsTotalForPayment({
      amount: 500,
      refunds: [
        { amount: 100, status: "APPROVED" },
        { amount: 50, status: "PAID" },
        { amount: 200, status: "PENDING" },
        { amount: 200, status: "REJECTED" },
      ],
    })
    expect(result).toBe(150)
  })

  it("ignores pending-only refunds", () => {
    expect(refundsTotalForPayment({ ...payment, refunds: [{ amount: 80, status: "PENDING" }] })).toBe(0)
    expect(refundsTotalForPayment(payment)).toBe(0)
  })

  it("never exceeds the payment amount", () => {
    expect(refundsTotalForPayment({ amount: 100, refunds: [{ amount: 300, status: "PAID" }] })).toBe(100)
  })
})

describe("maxRefundable", () => {
  it("is the payment amount minus approved/paid refunds", () => {
    expect(maxRefundable({ amount: 500, refunds: [{ amount: 120, status: "APPROVED" }] })).toBe(380)
    expect(
      maxRefundable({
        amount: 500,
        refunds: [
          { amount: 120, status: "APPROVED" },
          { amount: 30, status: "PAID" },
        ],
      })
    ).toBe(350)
  })

  it("ignores pending and rejected refunds", () => {
    expect(maxRefundable({ amount: 500, refunds: [{ amount: 500, status: "PENDING" }] })).toBe(500)
    expect(maxRefundable({ amount: 500, refunds: [{ amount: 500, status: "REJECTED" }] })).toBe(500)
  })

  it("clamps at zero once fully refunded", () => {
    expect(maxRefundable({ amount: 200, refunds: [{ amount: 200, status: "PAID" }] })).toBe(0)
    expect(maxRefundable({ amount: 200, refunds: [{ amount: 250, status: "APPROVED" }] })).toBe(0)
  })
})
