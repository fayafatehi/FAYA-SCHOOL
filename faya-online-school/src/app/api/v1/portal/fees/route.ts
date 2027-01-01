// Parent view of a child's finance: invoices + payments (student-scoped via the
// invoice relation). Admins must use the admin finance pages.
import { db } from "@/lib/prisma"
import { invoiceOutstanding } from "@/lib/finance-extras"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { getParentChildren, isChildOfParent } from "@/lib/portal"

/** GET /api/v1/portal/fees?studentId= — PARENT only. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("PARENT")) {
      return fail("FORBIDDEN", "Parent access only; admins use the finance pages", 403)
    }

    const url = new URL(req.url)
    const studentIdParam = url.searchParams.get("studentId") || ""

    const children = await getParentChildren(g.session.sub)
    if (children.length === 0) {
      return fail("NOT_FOUND", "No children linked to this account", 404)
    }

    // Default: first (primary) child.
    let child = children[0]
    if (studentIdParam) {
      if (!isChildOfParent(children, studentIdParam)) {
        return fail("FORBIDDEN", "Student is not your child", 403)
      }
      child = children.find((c) => c.studentId === studentIdParam) ?? children[0]
    }

    const [invoices, payments] = await Promise.all([
      db.invoice.findMany({
        // S5: a DRAFT invoice waits for approval — the family never sees one.
        where: { studentId: child.studentId, status: { notIn: ["DRAFT"] } },
        orderBy: { issueDate: "desc" },
        select: { id: true, invoiceNo: true, issueDate: true, dueDate: true, total: true, paid: true, credited: true, refunded: true, status: true, creditNotes: { where: { status: "APPROVED" }, select: { id: true, creditNo: true, amount: true, createdAt: true } } },
      }),
      // Payments reach the student through their invoices.
      db.payment.findMany({
        where: { invoice: { studentId: child.studentId } },
        orderBy: { paidAt: "desc" },
        take: 50,
        select: { id: true, receiptNo: true, amount: true, method: true, reference: true, walletName: true, paidAt: true },
      }),
    ])

    return ok({
      child: { studentId: child.studentId, fullName: child.fullName },
      invoices: invoices.map((i) => ({
        id: i.id,
        invoiceNo: i.invoiceNo,
        issueDate: i.issueDate,
        dueDate: i.dueDate,
        total: i.total,
        paid: i.paid,
        // M3: balance becomes the owed amount from the one rule; the family
        // also sees its APPROVED credit notes.
        credited: i.credited,
        balance: invoiceOutstanding(i),
        status: i.status,
        creditNotes: i.creditNotes,
      })),
      payments: payments.map((p) => ({
        id: p.id,
        receiptNo: p.receiptNo,
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        walletName: p.walletName,
        createdAt: p.paidAt,
      })),
    })
  })
}
