// M3: the decision on a credit note. finance:manage asks, somebody else with
// finance:approve decides — the asker cannot decide, the accountant has no
// finance:approve. At the decision the invoice is read again in the same
// transaction: all APPROVED credit notes never pass the invoice's total, the
// credited amount moves with a conditional update, and an invoice that becomes
// CANCELLED or PAID closes its family's waiting payment requests right there.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { RolledBack, undoable } from "@/lib/seq"
import { invoiceStatusOf, unchanged } from "@/lib/invoice-money"
import { round2 } from "@/lib/finance-extras"
import { closeWaitingRequests, tellRequestsClosed } from "@/lib/payment-requests"

const patchSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
})

type DecisionOutcome =
  | { ok: true; status: string; invoiceStatus: string; closedRequests: number }
  | { ok: false; code: string; message: string; status: number }

/** PATCH /api/v1/finance/credit-notes/[id] — decide a waiting credit note. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:approve")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const note = await db.creditNote.findUnique({ where: { id }, include: { invoice: { select: { id: true, invoiceNo: true, studentId: true } } } })
    if (!note) return fail("NOT_FOUND", "Credit note not found", 404)
    if (note.status !== "PENDING") {
      return fail("CONFLICT", "This credit note was already decided", 409)
    }
    // Nobody moves money alone: the person who asked cannot decide, whatever
    // their role is.
    if (note.requestedById && note.requestedById === g.session.sub) {
      return fail("FORBIDDEN", "The person who asked for the credit note cannot decide it", 403)
    }

    const body = patchSchema.parse(await req.json())

    const result = await undoable(async (): Promise<DecisionOutcome> => {
      return db.$transaction(
        async (tx): Promise<DecisionOutcome> => {
          const fresh = await tx.creditNote.findUnique({ where: { id } })
          if (!fresh) return { ok: false, code: "NOT_FOUND", message: "Credit note not found", status: 404 }
          if (fresh.status !== "PENDING") {
            return { ok: false, code: "CONFLICT", message: "This credit note was already decided", status: 409 }
          }

          if (body.status === "APPROVED") {
            // The invoice is read again INSIDE the transaction: all approved
            // credit notes never pass the invoice's total.
            const invoice = await tx.invoice.findUnique({ where: { id: fresh.invoiceId } })
            if (!invoice) return { ok: false, code: "NOT_FOUND", message: "Invoice not found", status: 404 }
            if (invoice.status === "CANCELLED") {
              return { ok: false, code: "VALIDATION_ERROR", message: "The invoice is already cancelled", status: 422 }
            }
            const approved = await tx.creditNote.aggregate({
              where: { invoiceId: fresh.invoiceId, status: "APPROVED" },
              _sum: { amount: true },
            })
            const taken = approved._sum.amount ?? 0
            if (taken + fresh.amount > invoice.total + 0.001) {
              return { ok: false, code: "VALIDATION_ERROR", message: "Approving this credit note would pass the invoice's total", status: 422 }
            }

            // Only one decision lands on a PENDING note.
            const moved = await tx.creditNote.updateMany({
              where: { id, status: "PENDING" },
              data: { status: "APPROVED", decidedById: g.session.sub, decidedAt: new Date() },
            })
            if (moved.count === 0) {
              return { ok: false, code: "CONCURRENT_UPDATE", message: "The credit note was decided at the same moment. Refresh and try again.", status: 409 }
            }

            // The credited amount moves with the invoice's old value in the
            // where — a concurrent refund or payment loses cleanly.
            const newCredited = round2(invoice.credited + fresh.amount)
            const nextStatus = invoiceStatusOf({ ...invoice, credited: newCredited })
            const movedInvoice = await tx.invoice.updateMany({
              where: unchanged(invoice),
              data: { credited: newCredited, status: nextStatus },
            })
            if (movedInvoice.count === 0) {
              // Thrown, not returned: the note's approval must be undone too.
              throw new RolledBack<DecisionOutcome>({ ok: false, code: "CONCURRENT_UPDATE", message: "The invoice changed at the same moment. Refresh and try again.", status: 409 })
            }

            // An invoice that just became CANCELLED or PAID closes its
            // family's waiting payment requests in the same transaction.
            const closedRequests = nextStatus === "CANCELLED" || nextStatus === "PAID" ? await closeWaitingRequests(tx, invoice.id) : 0
            return { ok: true, status: "APPROVED", invoiceStatus: nextStatus, closedRequests }
          }

          // REJECTED: only the note changes.
          const moved = await tx.creditNote.updateMany({
            where: { id, status: "PENDING" },
            data: { status: "REJECTED", decidedById: g.session.sub, decidedAt: new Date() },
          })
          if (moved.count === 0) {
            return { ok: false, code: "CONCURRENT_UPDATE", message: "The credit note was decided at the same moment. Refresh and try again.", status: 409 }
          }
          return { ok: true, status: "REJECTED", invoiceStatus: "UNCHANGED", closedRequests: 0 }
        },
        { maxWait: 10_000, timeout: 30_000 },
      )
    })

    if (!result.ok) return fail(result.code, result.message, result.status)

    // The family hears it without staff notes (the reason stays with the
    // school), and a guardian blocked from this child hears nothing.
    if (result.closedRequests > 0) {
      await tellRequestsClosed({
        studentId: note.invoice.studentId,
        invoiceNo: note.invoice.invoiceNo,
        documentNo: note.creditNo,
        cancelled: result.invoiceStatus === "CANCELLED",
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "CreditNote",
      entityId: id,
      meta: { creditNo: note.creditNo, invoiceNo: note.invoice.invoiceNo, to: result.status, invoiceStatus: result.invoiceStatus },
      ip: getClientIp(req),
    })

    return ok({ id, status: result.status, invoiceStatus: result.invoiceStatus })
  })
}
