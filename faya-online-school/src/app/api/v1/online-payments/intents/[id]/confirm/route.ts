// Confirm a payment intent (finance:manage): records the Payment on the
// invoice, updates the invoice status, and closes the intent. Mirrors the
// receipt numbering and status rules of POST /api/v1/finance.
//
// S5: a click counts once. The intent's state and the invoice's balance are
// read again INSIDE the transaction and both changes happen only if they are
// still the same as at that read — two clicks or two people never book the
// same money twice, and the total paid never passes the invoice. The second
// click gets a clear answer and no second receipt.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { emitWebhook } from "@/lib/webhooks"
import { sendInApp } from "@/lib/notify"
import { nextReference, RolledBack, undoable } from "@/lib/seq"
import { owedOf, invoiceStatusOf, unchanged } from "@/lib/invoice-money"
import { round2 } from "@/lib/finance-extras"
import { closeWaitingRequests, tellRequestsClosed } from "@/lib/payment-requests"

type ConfirmOutcome =
  | { ok: true; paymentId: string; receiptNo: string; invoiceStatus: string; closedRequests: number }
  | { ok: false; code: string; message: string; status: number; details?: unknown }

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

    const result = await undoable(() => nextReference(async (): Promise<ConfirmOutcome> => {
      return db.$transaction(async (tx): Promise<ConfirmOutcome> => {
        // The state is read again inside the transaction: only an intent still
        // awaiting confirmation, on an invoice that can still take the money.
        const fresh = await tx.paymentIntent.findUnique({
          where: { id },
          include: {
            invoice: {
              select: { id: true, invoiceNo: true, total: true, paid: true, credited: true, refunded: true, status: true },
            },
          },
        })
        if (!fresh) return { ok: false, code: "NOT_FOUND", message: "Payment intent not found", status: 404 }
        if (fresh.status !== "AWAITING_CONFIRMATION") {
          return {
            ok: false,
            code: "ALREADY_CONFIRMED",
            message: "This payment request was already confirmed — nothing was booked twice.",
            status: 409,
            details: { status: fresh.status },
          }
        }
        if (fresh.invoice.status === "DRAFT") {
          return { ok: false, code: "DRAFT_INVOICE", message: "A draft invoice waits for approval and takes no payment", status: 409 }
        }
        if (["PAID", "CANCELLED"].includes(fresh.invoice.status)) {
          return { ok: false, code: "ALREADY_SETTLED", message: "Invoice already settled", status: 409 }
        }
        // M3: what the family owes follows the ONE rule (credit notes and
        // money given back join the arithmetic).
        const owed = owedOf(fresh.invoice)
        if (fresh.amount > owed + 0.001) {
          return { ok: false, code: "OVER_PAYMENT", message: "Payment exceeds remaining balance", status: 422 }
        }

        // Receipt numbering mirrors POST /api/v1/finance exactly.
        const receiptCount = await tx.payment.count()
        const receiptNo = `RCP-${new Date().getFullYear()}-${String(receiptCount + 1).padStart(4, "0")}`

        const payment = await tx.payment.create({
          data: {
            invoiceId: fresh.invoiceId,
            receiptNo,
            amount: fresh.amount,
            method: fresh.method,
            reference: fresh.reference,
            // M2: the request's wallet name as it was on the day it was sent.
            walletName: fresh.walletName,
            receivedById: g.session.sub,
          },
        })

        const newPaid = round2(fresh.invoice.paid + fresh.amount)
        const invoiceStatus = invoiceStatusOf({ ...fresh.invoice, paid: newPaid })
        // Move the invoice only if nobody has touched it since the read above.
        const moved = await tx.invoice.updateMany({
          where: unchanged(fresh.invoice),
          data: { paid: newPaid, status: invoiceStatus },
        })
        if (moved.count === 0) {
          // Thrown, not returned: the receipt created above must be undone.
          throw new RolledBack<ConfirmOutcome>({ ok: false, code: "CONCURRENT_UPDATE", message: "The invoice changed at the same moment — nothing was booked twice. Refresh and try again.", status: 409 })
        }
        // M3: an invoice that just became PAID no longer needs the family's
        // OTHER waiting payment requests — closed in the same transaction,
        // except the one being confirmed right here.
        const closedRequests = invoiceStatus === "PAID" ? await closeWaitingRequests(tx, fresh.invoiceId, fresh.id) : 0

        // Close the intent only if it is still awaiting confirmation; on a
        // loss the whole transaction rolls back and no receipt is written.
        const closed = await tx.paymentIntent.updateMany({
          where: { id: fresh.id, status: "AWAITING_CONFIRMATION" },
          data: { status: "COMPLETED", completedAt: new Date() },
        })
        if (closed.count === 0) {
          throw new RolledBack<ConfirmOutcome>({ ok: false, code: "ALREADY_CONFIRMED", message: "This payment request was already confirmed — nothing was booked twice.", status: 409 })
        }

        // Keep the receipt link in gatewayPayload so the intents list can offer
        // the printable receipt without a Payment↔Intent foreign key.
        let payload: Record<string, unknown> = {}
        if (fresh.gatewayPayload) {
          try {
            payload = JSON.parse(fresh.gatewayPayload) as Record<string, unknown>
          } catch {
            payload = {}
          }
        }
        payload.receiptNo = receiptNo
        payload.paymentId = payment.id
        payload.confirmedAt = new Date().toISOString()

        await tx.paymentIntent.update({
          where: { id: fresh.id },
          data: { gatewayPayload: JSON.stringify(payload) },
        })

        return { ok: true, paymentId: payment.id, receiptNo, invoiceStatus, closedRequests }
      })
    }))

    if (!result.ok) return fail(result.code, result.message, result.status, result.details)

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

    if (result.closedRequests > 0) {
      await tellRequestsClosed({ studentId: intent.invoice.studentId, invoiceNo: intent.invoice.invoiceNo, documentNo: result.receiptNo, cancelled: false })
    }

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
