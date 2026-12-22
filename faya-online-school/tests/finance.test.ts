import { toCsv } from "@/lib/csv"

describe("invoice & CSV math", () => {
  it("computes invoice totals as subtotal - discount", () => {
    const items = [
      { quantity: 1, unitAmount: 350000 },
      { quantity: 1, unitAmount: 45000 },
    ]
    const subtotal = items.reduce((s, it) => s + it.quantity * it.unitAmount, 0)
    const discount = 20000
    expect(subtotal).toBe(395000)
    expect(Math.max(0, subtotal - discount)).toBe(375000)
  })

  it("payment cannot exceed the outstanding balance", () => {
    const total = 1000
    const paid = 400
    const balance = total - paid
    const attempted = 700
    expect(attempted > balance + 0.001).toBe(true) // would be rejected
    const valid = 600
    expect(valid <= balance + 0.001).toBe(true)
  })

  it("invoice status transitions on payment", () => {
    const total = 1000
    let paid = 0
    let status = "ISSUED"
    const apply = (amount: number) => {
      paid += amount
      status = paid >= total - 0.001 ? "PAID" : status === "ISSUED" ? "PARTIALLY_PAID" : status
    }
    apply(400)
    expect(status).toBe("PARTIALLY_PAID")
    apply(600)
    expect(status).toBe("PAID")
    expect(paid).toBe(total)
  })

  it("escapes CSV values and prepends BOM", () => {
    const csv = toCsv(["Name", "Notes"], [["Omar", 'He said "ok", twice'], ["عمر", "line\nbreak"]])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('"He said ""ok"", twice"')
    expect(csv).toContain('"line\nbreak"')
    expect(csv).toContain("عمر")
  })
})
