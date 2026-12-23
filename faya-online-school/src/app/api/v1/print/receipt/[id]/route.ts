// Printable receipt document payload (P8-07). The admin finance print link
// (/admin/print/receipt/[id]) can server-load its own data; this endpoint
// exists for client-side fetches and returns the same document shape the
// shared ReceiptPrint component expects.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPermission } from "@/lib/rbac"
import { docCode } from "@/lib/verify"

/** GET /api/v1/print/receipt/[id] — receipt document JSON (finance:read or portal owner). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const payment = await db.payment.findUnique({
      where: { id },
      include: {
        invoice: {
          select: {
            invoiceNo: true,
            studentId: true,
            student: { select: { fullName: true, fullNameAr: true } },
          },
        },
      },
    })
    if (!payment) return fail("NOT_FOUND", "Payment not found", 404)

    if (!hasPermission(g.session.perms, "finance:read")) {
      // Portal fallback: the student themself or one of their guardians.
      const invoice = payment.invoice
      let owner = false
      const own = await db.student.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      if (own?.id === invoice.studentId) owner = true
      if (!owner) {
        const children = await db.studentGuardian.findMany({
          where: { guardian: { userId: g.session.sub } },
          select: { studentId: true },
        })
        owner = children.some((c) => c.studentId === invoice.studentId)
      }
      if (!owner) return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    return ok({
      receiptNo: payment.receiptNo,
      amount: payment.amount,
      paidAt: payment.paidAt,
      method: payment.method,
      reference: payment.reference,
      invoiceNo: payment.invoice.invoiceNo,
      studentName: payment.invoice.student.fullName,
      studentNameAr: payment.invoice.student.fullNameAr,
      docCode: docCode("RECEIPT", payment.id),
    })
  })
}
