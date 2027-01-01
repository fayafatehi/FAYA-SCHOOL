import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { canReadStudent, studentAccess } from "@/lib/student-access"
import { invoiceOutstanding, round2 } from "@/lib/finance-extras"

/**
 * GET /api/v1/finance/statements?studentId — per-student financial statement:
 * invoices (with item counts and payments), refunds tied via payments, active
 * scholarships and computed totals (invoiced / paid / refunded / outstanding).
 * Families may ask for their own children only.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const studentId = url.searchParams.get("studentId")
    if (!studentId) return fail("VALIDATION_ERROR", "studentId is required", 422)

    const access = await studentAccess(g.session, "finance:read")
    if (!canReadStudent(access, studentId)) {
      return fail("FORBIDDEN", "Not your child", 403)
    }

    const student = await db.student.findUnique({ where: { id: studentId } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const [invoices, refunds, scholarships, creditNotes] = await Promise.all([
      db.invoice.findMany({
        where: { studentId },
        orderBy: { issueDate: "desc" },
        include: {
          items: { select: { id: true } },
          payments: { orderBy: { paidAt: "asc" } },
        },
      }),
      db.refund.findMany({
        where: { payment: { invoice: { studentId } } },
        orderBy: { createdAt: "desc" },
        include: { payment: { select: { id: true, receiptNo: true, amount: true } } },
      }),
      db.scholarship.findMany({
        where: { studentId, isActive: true },
        orderBy: { id: "desc" },
      }),
      // M3: credit notes are their own lines — a family sees APPROVED ones
      // only; one that waits or was refused is staff business.
      db.creditNote.findMany({
        where: { invoice: { studentId }, ...(access.all ? {} : { status: "APPROVED" }) },
        orderBy: { createdAt: "desc" },
        include: { invoice: { select: { invoiceNo: true } } },
      }),
    ])

    const paymentsById = new Map<string, { amount: number }>()
    for (const inv of invoices) {
      for (const pm of inv.payments) paymentsById.set(pm.id, pm)
    }

    // S5: a DRAFT waits for approval — never in a total of what is owed, and
    // a family's statement never shows one. Finance staff still see the row.
    const activeInvoices = invoices.filter((inv) => inv.status !== "CANCELLED" && inv.status !== "DRAFT")
    const visibleInvoices = access.all ? invoices : activeInvoices

    // Approved/paid refunds, grouped per payment so each payment's refundable
    // total is counted exactly once.
    const refundsByPayment = new Map<string, { amount: number; status: string }[]>()
    for (const r of refunds) {
      const group = refundsByPayment.get(r.paymentId) ?? []
      group.push({ amount: r.amount, status: r.status })
      refundsByPayment.set(r.paymentId, group)
    }

    // M3: the totals follow the one rule — invoiced minus credited, received
    // minus given back — so every line and the totals add up.
    const visibleCreditNotes = access.all ? creditNotes : creditNotes.filter((c) => c.status === "APPROVED")
    const totals = {
      invoiced: round2(activeInvoices.reduce((sum, inv) => sum + inv.total - inv.credited, 0)),
      credited: round2(activeInvoices.reduce((sum, inv) => sum + inv.credited, 0)),
      paid: round2(activeInvoices.reduce((sum, inv) => sum + inv.paid, 0)),
      refunded: round2(activeInvoices.reduce((sum, inv) => sum + inv.refunded, 0)),
      outstanding: round2(activeInvoices.reduce((sum, inv) => sum + invoiceOutstanding(inv), 0)),
    }

    return ok({
      student: {
        id: student.id,
        fullName: student.fullName,
        fullNameAr: student.fullNameAr,
        studentNo: student.studentNo,
        status: student.status,
      },
      invoices: visibleInvoices.map((inv) => ({
        id: inv.id,
        invoiceNo: inv.invoiceNo,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        status: inv.status,
        subtotal: inv.subtotal,
        discount: inv.discount,
        total: inv.total,
        paid: inv.paid,
        credited: inv.credited,
        refunded: inv.refunded,
        outstanding: invoiceOutstanding(inv),
        itemsCount: inv.items.length,
        payments: inv.payments.map((pm) => ({
          id: pm.id,
          receiptNo: pm.receiptNo,
          amount: pm.amount,
          method: pm.method,
          walletName: pm.walletName,
          paidAt: pm.paidAt,
        })),
      })),
      creditNotes: visibleCreditNotes.map((c) => ({
        id: c.id,
        creditNo: c.creditNo,
        invoiceNo: c.invoice.invoiceNo,
        amount: c.amount,
        status: c.status,
        createdAt: c.createdAt,
      })),
      refunds: refunds.map((r) => ({
        id: r.id,
        amount: r.amount,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
        receiptNo: r.payment.receiptNo,
      })),
      scholarships: scholarships.map((s) => ({
        id: s.id,
        name: s.name,
        nameAr: s.nameAr,
        type: s.type,
        value: s.value,
        startDate: s.startDate,
        endDate: s.endDate,
      })),
      totals,
    })
  })
}
