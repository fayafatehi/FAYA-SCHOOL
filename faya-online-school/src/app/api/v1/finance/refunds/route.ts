import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { maxRefundable } from "@/lib/finance-extras"
import { owedOf, toGiveBackOf } from "@/lib/invoice-money"
import { studentAccess, studentIdFilter } from "@/lib/student-access"

const createSchema = z.object({
  paymentId: z.string().min(1),
  amount: z.number().positive(),
  reason: z.string().trim().min(3).max(500),
})

/** GET /api/v1/finance/refunds?status — refunds with payment/invoice/student names; families see their own. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response

    const access = await studentAccess(g.session, "finance:read")

    const url = new URL(req.url)
    const status = url.searchParams.get("status") ?? ""

    const rows = await db.refund.findMany({
      where: { status: status || undefined, payment: { invoice: { studentId: studentIdFilter(access) } } },
      orderBy: { createdAt: "desc" },
      include: {
        payment: {
          select: {
            id: true,
            receiptNo: true,
            amount: true,
            paidAt: true,
            refunds: { select: { amount: true, status: true } },
            invoice: {
              select: {
                id: true,
                invoiceNo: true,
                total: true,
                paid: true,
                credited: true,
                refunded: true,
                status: true,
                student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } },
              },
            },
          },
        },
        requested: { select: { id: true, fullName: true } },
        decided: { select: { id: true, fullName: true } },
      },
    })

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        paymentId: r.paymentId,
        amount: r.amount,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
        decidedAt: r.decidedAt,
        requestedBy: r.requested?.fullName ?? null,
        decidedBy: r.decided?.fullName ?? null,
        payment: {
          id: r.payment.id,
          receiptNo: r.payment.receiptNo,
          amount: r.payment.amount,
          paidAt: r.payment.paidAt,
          invoiceNo: r.payment.invoice.invoiceNo,
          studentId: r.payment.invoice.student.id,
          studentName: r.payment.invoice.student.fullName,
          studentNameAr: r.payment.invoice.student.fullNameAr,
          studentNo: r.payment.invoice.student.studentNo,
          // M3: the invoice's numbers under the one rule — the "owes X again"
          // warning reads owed from here.
          invoice: {
            owed: owedOf(r.payment.invoice),
            toGiveBack: toGiveBackOf(r.payment.invoice),
          },
        },
        // What can still be refunded from this payment right now.
        refundable: maxRefundable(r.payment),
      })),
    })
  })
}

/** POST /api/v1/finance/refunds — create a PENDING refund against a payment. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const payment = await db.payment.findUnique({
      where: { id: body.paymentId },
      include: {
        refunds: { select: { amount: true, status: true } },
        invoice: { select: { schoolId: true } },
      },
    })
    if (!payment) return fail("NOT_FOUND", "Payment not found", 404)

    if (body.amount > maxRefundable(payment) + 0.001) {
      return fail("VALIDATION_ERROR", "Refund exceeds refundable amount", 422)
    }

    const refund = await db.refund.create({
      data: {
        schoolId: payment.invoice.schoolId,
        paymentId: body.paymentId,
        amount: body.amount,
        reason: body.reason,
        status: "PENDING",
        requestedById: g.session.sub,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Refund",
      entityId: refund.id,
      meta: { paymentId: body.paymentId, receiptNo: payment.receiptNo, amount: body.amount },
      ip: getClientIp(req),
    })

    return ok({ id: refund.id }, 201)
  })
}
