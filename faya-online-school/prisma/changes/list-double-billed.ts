/**
 * M1 — list double-billed students (READ-ONLY, changes nothing).
 *
 * A fault before M1 let fee generation bill the same student twice for the
 * same fee type of the same school year (two presses before the year started
 * or after it ended). This script lists the damage a school may still carry:
 * every pair of non-cancelled invoices that bill one student for one fee type
 * within one school year — by the invoice's academicYearId, or by its issue
 * date falling inside the year when the invoice has no year (the last day
 * included).
 *
 * It prints invoice numbers, amounts and whether something was paid — never
 * a name, and it never writes.
 *
 * Run it any time:
 *   npx tsx prisma/changes/list-double-billed.ts
 * Safe to run twice: it only reads.
 */
import { db } from "../../src/lib/prisma"

/** The year an invoice bills: its academicYearId, or the one year its issueDate falls in. */
async function yearOf(invoice: { schoolId: string; academicYearId: string | null; issueDate: Date }): Promise<string | null> {
  if (invoice.academicYearId) return invoice.academicYearId
  const years = await db.academicYear.findMany({ where: { schoolId: invoice.schoolId }, select: { id: true, startDate: true, endDate: true } })
  const endOfLastDay = (d: Date) => d.getTime() + 24 * 60 * 60_000 - 1
  const hit = years.filter((y) => invoice.issueDate >= y.startDate && invoice.issueDate.getTime() <= endOfLastDay(y.endDate))
  return hit.length === 1 ? hit[0].id : null
}

export async function listDoubleBilled(): Promise<{ pairs: { a: string; b: string; amountA: number; amountB: number; paidA: number; paidB: number }[] }> {
  const invoices = await db.invoice.findMany({
    where: { status: { not: "CANCELLED" } },
    select: { id: true, invoiceNo: true, studentId: true, schoolId: true, academicYearId: true, issueDate: true, total: true, paid: true, items: { select: { feeTypeId: true } } },
  })

  // key: student + fee type + school year — a bucket with two or more
  // invoices is a double bill.
  const buckets = new Map<string, { invoiceNo: string; total: number; paid: number }[]>()
  for (const inv of invoices) {
    const yearId = await yearOf(inv)
    if (!yearId) continue
    for (const item of inv.items) {
      if (!item.feeTypeId) continue
      const key = `${inv.studentId}|${item.feeTypeId}|${yearId}`
      const list = buckets.get(key) ?? []
      list.push({ invoiceNo: inv.invoiceNo, total: inv.total, paid: inv.paid })
      buckets.set(key, list)
    }
  }

  const pairs: { a: string; b: string; amountA: number; amountB: number; paidA: number; paidB: number }[] = []
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        pairs.push({ a: list[i].invoiceNo, b: list[j].invoiceNo, amountA: list[i].total, amountB: list[j].total, paidA: list[i].paid, paidB: list[j].paid })
      }
    }
  }
  return { pairs }
}

if (require.main === module) {
  listDoubleBilled()
    .then(({ pairs }) => {
      console.log(`Double-billed fee lines (same student, same fee type, same school year): ${pairs.length}`)
      for (const p of pairs) {
        console.log(`${p.a} (amount ${p.amountA}, paid ${p.paidA})  +  ${p.b} (amount ${p.amountB}, paid ${p.paidB})`)
      }
      if (pairs.length === 0) console.log("Nothing to repair.")
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
