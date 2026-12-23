// Confirm a payment intent (finance:manage): records the Payment on the
// invoice, updates the invoice status, and closes the intent. Mirrors the
// receipt numbering and status rules of POST /api/v1/finance.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { emitWebhook } from "@/lib/webhooks"
import { sendInApp } from "@/lib/notify"

/** POST /api/v1/online-payments/intents/[id]/confirm — AWAITING_CONFIRMATION → COMPLETED. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const { id } = await ctx.params

    const intent = await db.paymentIntent.findUnique({
      where: { id },
      include: {
        invoice: {
          select: { id: true, invoiceNo: true, total: true, paid: true, status: true, schoolId: true, studentId: true },
        },
      },
    })
    if (!intent) return fail("NOT_FOUND", "Payment intent not found", 404)
    if (intent.status !== "AWAITING_CONFIRMATION") {
      return fail("VALIDATION_ERROR", "Only intents awaiting confirmation can be confirmed", 422, { status: intent.status })
    }

    const result = await db.$transaction(async (tx) => {
      // Receipt numbering mirrors POST /api/v1/finance exactly.
      const receiptCount = await tx.payment.count()
      const receiptNo = `RCP-${new Date().getFullYear()}-${String(receiptCount + 1).padStart(4, "0")}`

      const payment = await tx.payment.create({
        data: {
          invoiceId: intent.invoiceId,
          receiptNo,
          amount: intent.amount,
          method: intent.method,
          reference: intent.reference,
          receivedById: g.session.sub,
        },
      })

      const newPaid = intent.invoice.paid + intent.amount
      const invoiceStatus =
        newPaid >= intent.invoice.total - 0.001 ? "PAID" : intent.invoice.status === "ISSUED" ? "PARTIALLY_PAID" : intent.invoice.status
      await tx.invoice.update({ where: { id: intent.invoiceId }, data: { paid: newPaid, status: invoiceStatus } })

      // Keep the receipt link in gatewayPayload so the intents list can offer
      // the printable receipt without a Payment↔Intent foreign key.
      let payload: Record<string, unknown> = {}
      if (intent.gatewayPayload) {
        try {
          payload = JSON.parse(intent.gatewayPayload) as Record<string, unknown>
        } catch {
          payload = {}
        }
      }
      payload.receiptNo = receiptNo
      payload.paymentId = payment.id
      payload.confirmedAt = new Date().toISOString()

      await tx.paymentIntent.update({
        where: { id: intent.id },
        data: { status: "COMPLETED", completedAt: new Date(), gatewayPayload: JSON.stringify(payload) },
      })

      return { paymentId: payment.id, receiptNo, invoiceStatus }
    })

    // Non-fatal post-commit side effects.
    await emitWebhook(intent.invoice.schoolId, "payment.recorded", {
      receiptNo: result.receiptNo,
      amount: intent.amount,
      invoiceId: intent.invoiceId,
    })

    const student = await db.student.findUnique({
      where: { id: intent.invoice.studentId },
      select: { userId: true },
    })
    await sendInApp({
      userIds: student?.userId ? [student.userId] : [],
      title: "Payment confirmed",
      titleAr: "تم تأكيد الدفع",
      body: `${intent.invoice.invoiceNo} — ${result.receiptNo}`,
      bodyAr: `${intent.invoice.invoiceNo} — ${result.receiptNo}`,
      type: "SUCCESS",
      link: "/portal",
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Payment",
      entityId: result.paymentId,
      meta: { viaIntent: intent.id, receiptNo: result.receiptNo, amount: intent.amount, invoiceNo: intent.invoice.invoiceNo },
      ip: getClientIp(req),
    })

    return ok({ id: result.paymentId, receiptNo: result.receiptNo, invoiceStatus: result.invoiceStatus }, 201)
  })
}
