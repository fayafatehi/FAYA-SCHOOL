// S5: nobody moves money alone. An invoice with a discount is saved as DRAFT
// ("waiting for approval"); this route is the decision. Approving needs
// finance:approve (school administrator, super administrator — never the
// accountant) and the person who made the invoice cannot decide, whatever
// their role is. Approve → ISSUED, reject → CANCELLED; who and when is stored.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { invoiceStatusOf } from "@/lib/invoice-money"

const patchSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
})

type DecisionOutcome = { ok: true; status: string } | { ok: false; code: string; message: string; status: number }

/** PATCH /api/v1/finance/invoices/[id] — decide a waiting (DRAFT) invoice. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:approve")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const invoice = await db.invoice.findUnique({ where: { id } })
    if (!invoice) return fail("NOT_FOUND", "Invoice not found", 404)
    if (invoice.status !== "DRAFT") {
      return fail("CONFLICT", "Only an invoice waiting for approval can be decided", 409)
    }
    // S5: the person who made the invoice cannot decide it — an accountant,
    // a school administrator or a super administrator alike.
    if (invoice.createdById === g.session.sub) {
      return fail("FORBIDDEN", "The person who made the invoice cannot decide it", 403)
    }

    const body = patchSchema.parse(await req.json())

    const result = await db.$transaction(async (tx): Promise<DecisionOutcome> => {
      const fresh = await tx.invoice.findUnique({ where: { id } })
      if (!fresh) return { ok: false, code: "NOT_FOUND", message: "Invoice not found", status: 404 }
      if (fresh.status !== "DRAFT") {
        return { ok: false, code: "CONFLICT", message: "Only an invoice waiting for approval can be decided", status: 409 }
      }
      // S5: the limit is checked again at the approval — a discount can never
      // be more than the sum of the lines.
      if (fresh.discount > fresh.subtotal + 0.001) {
        return { ok: false, code: "VALIDATION_ERROR", message: "Discount exceeds the invoice lines", status: 422 }
      }
      // A discount of the whole amount leaves nothing to pay: such an invoice
      // is settled at once (src/lib/invoice-money.ts).
      const status = body.action === "APPROVE" ? invoiceStatusOf({ ...fresh, status: "ISSUED" }) : "CANCELLED"
      const moved = await tx.invoice.updateMany({
        where: { id, status: "DRAFT" },
        data: { status, decidedById: g.session.sub, decidedAt: new Date() },
      })
      if (moved.count === 0) {
        return { ok: false, code: "CONCURRENT_UPDATE", message: "The invoice was decided at the same moment. Refresh and try again.", status: 409 }
      }
      return { ok: true, status }
    })

    if (!result.ok) return fail(result.code, result.message, result.status)

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Invoice",
      entityId: id,
      meta: { to: result.status, waitingApproval: false },
      ip: getClientIp(req),
    })

    return ok({ id, status: result.status })
  })
}
