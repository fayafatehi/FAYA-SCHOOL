import { db } from "@/lib/prisma"
import { invoiceOutstanding } from "@/lib/finance-extras"
import { guard, isGuardFailure, handle } from "@/lib/api"
import { toCsv } from "@/lib/csv"
import { logAudit, getClientIp } from "@/lib/audit"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:export")
    if (isGuardFailure(g)) return g.response

    const invoices = await db.invoice.findMany({
      where: { status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] } },
      orderBy: { issueDate: "asc" },
      include: { student: { select: { fullName: true, studentNo: true } } },
    })

    const rows = invoices.map((inv) => [
      inv.invoiceNo,
      inv.student.studentNo,
      inv.student.fullName,
      inv.status,
      inv.total,
      inv.paid,
      // M3: the owed amount from the one rule.
      invoiceOutstanding(inv),
      inv.dueDate ? inv.dueDate.toISOString().slice(0, 10) : "",
    ])

    const csv = toCsv(["Invoice", "Student ID", "Student", "Status", "Total", "Paid", "Balance", "Due Date"], rows)
    await logAudit({ userId: g.session.sub, action: "EXPORT", entity: "Invoice", meta: { count: rows.length }, ip: getClientIp(req) })

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="faya-outstanding-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    })
  })
}
