import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { staffHasPermission } from "@/lib/student-access"
import { invoiceStatusOf, unchanged } from "@/lib/invoice-money"
import { round2 } from "@/lib/finance-extras"
import { getWallets, usableWallet } from "@/lib/wallets"
import { RolledBack, undoable } from "@/lib/seq"

const patchSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "PAID"]),
  // M3: how the money went back to the family (recorded when marking PAID).
  method: z.enum(["CASH", "BANK_TRANSFER", "CARD", "ONLINE", "WALLET"]).optional(),
  reference: z.string().trim().max(80).optional().or(z.literal("")),
  walletId: z.string().trim().optional().or(z.literal("")),
})

/** Allowed lifecycle transitions: PENDING -> APPROVED/REJECTED, APPROVED -> PAID. */
const TRANSITIONS: Record<string, string[]> = {
  PENDING: ["APPROVED", "REJECTED"],
  APPROVED: ["PAID"],
  REJECTED: [],
  PAID: [],
}

type RefundOutcome =
  | { ok: true; status: string; invoiceStatus?: string }
  | { ok: false; code: string; message: string; status: number }

/**
 * PATCH /api/v1/finance/refunds/[id] — decide (approve/reject) or mark paid.
 *
 * S5: nobody moves money alone. Approving and rejecting need finance:approve
 * (school administrator, super administrator — the accountant has none), and
 * the person who asked for the refund cannot decide it, whatever their role
 * is, super administrator included. Marking an approved refund as paid needs
 * finance:manage. At the approval the limit is checked again, in the same
 * transaction, so that all approved and paid refunds of a payment never pass
 * its amount — and only one decision lands on a PENDING refund.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    // guard() only authenticates here; the permission follows the action.
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const refund = await db.refund.findUnique({ where: { id } })
    if (!refund) return fail("NOT_FOUND", "Refund not found", 404)

    const body = patchSchema.parse(await req.json())
    if (!TRANSITIONS[refund.status]?.includes(body.status)) {
      return fail("VALIDATION_ERROR", `Cannot move refund from ${refund.status} to ${body.status}`, 422)
    }

    if (body.status === "APPROVED" || body.status === "REJECTED") {
      if (!staffHasPermission(g.session.roles, "finance:approve")) {
        return fail("FORBIDDEN", "Insufficient permissions", 403)
      }
      if (refund.requestedById && refund.requestedById === g.session.sub) {
        return fail("FORBIDDEN", "The person who asked for the refund cannot decide it", 403)
      }
    } else {
      // Marking an approved refund as paid is a finance-office action.
      if (!staffHasPermission(g.session.roles, "finance:manage")) {
        return fail("FORBIDDEN", "Insufficient permissions", 403)
      }
    }

    // M3: the wallet's name comes from the server's own list, resolved
    // before the transaction (after any database error a transaction is
    // lost — no retry-worthy read inside it).
    // The daily closing counts by channel, so the payout names one.
    if (body.status === "PAID" && !body.method) {
      return fail("VALIDATION_ERROR", "Say how the money was given back", 422)
    }
    let walletName: string | null = null
    if (body.status === "PAID" && body.method === "WALLET") {
      const wallet = usableWallet(await getWallets(), body.walletId)
      if (!wallet) return fail("VALIDATION_ERROR", "Choose an active wallet for a wallet refund", 422)
      walletName = wallet.name
    }

    // undoable: a refusal thrown inside undoes the paid mark and still gives
    // the caller an ordinary answer.
    const result = await undoable(() => db.$transaction(async (tx): Promise<RefundOutcome> => {
      const fresh = await tx.refund.findUnique({ where: { id } })
      if (!fresh) return { ok: false, code: "NOT_FOUND", message: "Refund not found", status: 404 }
      if (fresh.status !== refund.status) {
        return { ok: false, code: "CONFLICT", message: "The refund was decided at the same moment. Refresh and try again.", status: 409 }
      }

      if (body.status === "APPROVED") {
        // Serialise concurrent approvals of the same payment: this no-op write
        // takes the payment's row lock, so a second approval waits here, then
        // re-reads the siblings below and refuses.
        const payment = await tx.payment.findUnique({ where: { id: fresh.paymentId } })
        if (!payment) return { ok: false, code: "NOT_FOUND", message: "Payment not found", status: 404 }
        await tx.payment.update({ where: { id: payment.id }, data: { receiptNo: payment.receiptNo } })
        // S5: the limit is checked again at the approval, in the same
        // transaction — approved and paid refunds of a payment never pass it.
        const siblings = await tx.refund.findMany({
          where: { paymentId: fresh.paymentId, status: { in: ["APPROVED", "PAID"] } },
          select: { amount: true },
        })
        const taken = siblings.reduce((sum, r) => sum + r.amount, 0)
        if (taken + fresh.amount > payment.amount + 0.001) {
          return { ok: false, code: "VALIDATION_ERROR", message: "Approving this refund would pass the payment's amount", status: 422 }
        }
      }

      if (body.status === "PAID") {
        // M3: the money actually leaves — who paid it out, when, by which
        // channel, and the amount joins invoice.refunded so the family owes
        // it again unless a credit note took it off. All in the same
        // transaction, with the invoice's old values in the where.
        const payment = await tx.payment.findUnique({ where: { id: fresh.paymentId }, include: { invoice: true } })
        if (!payment) return { ok: false, code: "NOT_FOUND", message: "Payment not found", status: 404 }
        const paidData = {
          status: "PAID" as const,
          paidById: g.session.sub,
          paidAt: new Date(),
          method: body.method ?? null,
          walletName,
          reference: body.reference || null,
        }
        const moved = await tx.refund.updateMany({
          where: { id, status: fresh.status },
          data: paidData,
        })
        if (moved.count === 0) {
          return { ok: false, code: "CONCURRENT_UPDATE", message: "The refund was decided at the same moment. Refresh and try again.", status: 409 }
        }
        const invoice = payment.invoice
        const newRefunded = round2(invoice.refunded + fresh.amount)
        const nextStatus = invoiceStatusOf({ ...invoice, refunded: newRefunded })
        const movedInvoice = await tx.invoice.updateMany({
          where: unchanged(invoice),
          data: { refunded: newRefunded, status: nextStatus },
        })
        if (movedInvoice.count === 0) {
          // Thrown, not returned: the paid mark must be undone with it.
          throw new RolledBack<RefundOutcome>({ ok: false, code: "CONCURRENT_UPDATE", message: "The invoice changed at the same moment. Refresh and try again.", status: 409 })
        }
        return { ok: true, status: "PAID", invoiceStatus: nextStatus }
      }

      const moved = await tx.refund.updateMany({
        where: { id, status: fresh.status },
        data: { status: body.status, decidedById: g.session.sub, decidedAt: new Date() },
      })
      if (moved.count === 0) {
        return { ok: false, code: "CONCURRENT_UPDATE", message: "The refund was decided at the same moment. Refresh and try again.", status: 409 }
      }
      return { ok: true, status: body.status }
    }))

    if (!result.ok) return fail(result.code, result.message, result.status)

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Refund",
      entityId: id,
      meta: { from: refund.status, to: result.status },
      ip: getClientIp(req),
    })

    return ok({ id, status: result.status })
  })
}
