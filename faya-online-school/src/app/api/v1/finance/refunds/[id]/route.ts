import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "PAID"]),
})

/** Allowed lifecycle transitions: PENDING -> APPROVED/REJECTED, APPROVED -> PAID. */
const TRANSITIONS: Record<string, string[]> = {
  PENDING: ["APPROVED", "REJECTED"],
  APPROVED: ["PAID"],
  REJECTED: [],
  PAID: [],
}

/** PATCH /api/v1/finance/refunds/[id] — decide (approve/reject) or mark paid. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const refund = await db.refund.findUnique({ where: { id } })
    if (!refund) return fail("NOT_FOUND", "Refund not found", 404)

    const body = patchSchema.parse(await req.json())
    if (!TRANSITIONS[refund.status]?.includes(body.status)) {
      return fail("VALIDATION_ERROR", `Cannot move refund from ${refund.status} to ${body.status}`, 422)
    }

    const updated = await db.refund.update({
      where: { id },
      data: {
        status: body.status,
        decidedById: g.session.sub,
        decidedAt: new Date(),
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Refund",
      entityId: id,
      meta: { from: refund.status, to: body.status },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, status: updated.status })
  })
}
