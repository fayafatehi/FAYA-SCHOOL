// The one number for "what families owe in all", for the home page and the
// finance page. It adds up what each invoice is owed (src/lib/invoice-money.ts)
// and never takes one family's money off another family's debt.
import { db } from "@/lib/prisma"
import { round2 } from "@/lib/finance-extras"
import { owedOf } from "@/lib/invoice-money"

export async function owedInTotal(): Promise<number> {
  const open = await db.invoice.findMany({
    where: { status: { notIn: ["CANCELLED", "DRAFT", "PAID"] } },
    select: { total: true, paid: true, credited: true, refunded: true },
  })
  return round2(open.reduce((sum, inv) => sum + owedOf(inv), 0))
}
