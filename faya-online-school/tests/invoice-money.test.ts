/**
 * M3 — the ONE rule for what an invoice is owed, as a table of cases. Every
 * number a screen shows about an invoice comes from this file, so the table
 * is the contract: owed, what to give back, and the status.
 */
import { invoiceMoneyOf, netPaidOf, owedOf, toGiveBackOf, invoiceStatusOf } from "@/lib/invoice-money"

interface Row {
  total: number
  paid: number
  credited: number
  refunded: number
  status?: string
}

const CASES: { name: string; row: Row; netPaid: number; owed: number; toGiveBack: number; status: string }[] = [
  { name: "a fresh invoice owes everything", row: { total: 1000, paid: 0, credited: 0, refunded: 0 }, netPaid: 0, owed: 1000, toGiveBack: 0, status: "ISSUED" },
  { name: "a part payment lowers the owed", row: { total: 1000, paid: 400, credited: 0, refunded: 0 }, netPaid: 400, owed: 600, toGiveBack: 0, status: "PARTIALLY_PAID" },
  { name: "a full payment settles it", row: { total: 1000, paid: 1000, credited: 0, refunded: 0 }, netPaid: 1000, owed: 0, toGiveBack: 0, status: "PAID" },
  { name: "a DRAFT stays DRAFT whatever the numbers", row: { total: 1000, paid: 0, credited: 0, refunded: 0, status: "DRAFT" }, netPaid: 0, owed: 1000, toGiveBack: 0, status: "DRAFT" },
  { name: "a DRAFT with a payment still waits", row: { total: 1000, paid: 200, credited: 0, refunded: 0, status: "DRAFT" }, netPaid: 200, owed: 800, toGiveBack: 0, status: "DRAFT" },
  { name: "a credit note lowers the owed", row: { total: 1000, paid: 0, credited: 300, refunded: 0 }, netPaid: 0, owed: 700, toGiveBack: 0, status: "PARTIALLY_PAID" },
  { name: "a credit note for everything cancels it (nothing paid)", row: { total: 1000, paid: 0, credited: 1000, refunded: 0 }, netPaid: 0, owed: 0, toGiveBack: 0, status: "CANCELLED" },
  { name: "credited with money paid: owed 0, give the extra back (PAID until the payout)", row: { total: 1000, paid: 1000, credited: 1000, refunded: 0 }, netPaid: 1000, owed: 0, toGiveBack: 1000, status: "PAID" },
  { name: "the refund paid out leaves a cancelled invoice (the cancel flow)", row: { total: 1000, paid: 1000, credited: 1000, refunded: 1000 }, netPaid: 0, owed: 0, toGiveBack: 0, status: "CANCELLED" },
  { name: "a refund given back makes the family owe again (no credit note)", row: { total: 1000, paid: 1000, credited: 0, refunded: 500 }, netPaid: 500, owed: 500, toGiveBack: 0, status: "PARTIALLY_PAID" },
  { name: "the refunded amount can never make owed negative", row: { total: 1000, paid: 1000, credited: 0, refunded: 1200 }, netPaid: -200, owed: 1200, toGiveBack: 0, status: "ISSUED" },
  { name: "over-payment shows as money to give back", row: { total: 1000, paid: 1200, credited: 0, refunded: 0 }, netPaid: 1200, owed: 0, toGiveBack: 200, status: "PAID" },
  { name: "a partly credited invoice still owes the rest", row: { total: 1000, paid: 500, credited: 200, refunded: 0 }, netPaid: 500, owed: 300, toGiveBack: 0, status: "PARTIALLY_PAID" },
  { name: "credit plus payment past the total means money back", row: { total: 1000, paid: 900, credited: 500, refunded: 0 }, netPaid: 900, owed: 0, toGiveBack: 400, status: "PAID" },
  { name: "float dust settles on the nearest cent", row: { total: 1000.005, paid: 500.002, credited: 0, refunded: 0 }, netPaid: 500, owed: 500.01, toGiveBack: 0, status: "PARTIALLY_PAID" },
  { name: "a refund on a credit-noted invoice gives back only what is left", row: { total: 1000, paid: 1000, credited: 400, refunded: 300 }, netPaid: 700, owed: 0, toGiveBack: 100, status: "PAID" },
  { name: "a discount of the whole amount leaves a settled invoice, not a cancelled one", row: { total: 0, paid: 0, credited: 0, refunded: 0 }, netPaid: 0, owed: 0, toGiveBack: 0, status: "PAID" },
  { name: "the cancelled rule needs net paid at zero too", row: { total: 1000, paid: 100, credited: 1000, refunded: 0 }, netPaid: 100, owed: 0, toGiveBack: 100, status: "PAID" },
]

describe("M3 — the invoice money rule", () => {
  for (const c of CASES) {
    it(c.name, () => {
      expect(netPaidOf(c.row)).toBe(c.netPaid)
      expect(owedOf(c.row)).toBe(c.owed)
      expect(toGiveBackOf(c.row)).toBe(c.toGiveBack)
      expect(invoiceStatusOf(c.row)).toBe(c.status)
      const all = invoiceMoneyOf(c.row)
      expect(all).toEqual({ netPaid: c.netPaid, owed: c.owed, toGiveBack: c.toGiveBack, status: c.status })
    })
  }
})
