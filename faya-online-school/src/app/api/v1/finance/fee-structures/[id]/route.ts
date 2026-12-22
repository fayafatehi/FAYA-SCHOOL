import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  amount: z.number().min(0).max(10000000).optional(),
  isActive: z.boolean().optional(),
})

/** PATCH /api/v1/finance/fee-structures/[id] — update amount and/or active flag. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const structure = await db.feeStructure.findUnique({ where: { id } })
    if (!structure) return fail("NOT_FOUND", "Fee structure not found", 404)

    const body = patchSchema.parse(await req.json())
    if (body.amount === undefined && body.isActive === undefined) {
      return fail("VALIDATION_ERROR", "Nothing to update", 422)
    }

    const updated = await db.feeStructure.update({
      where: { id },
      data: {
        amount: body.amount ?? undefined,
        isActive: body.isActive ?? undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "FeeStructure",
      entityId: id,
      meta: { fields: Object.keys(body), amount: updated.amount, isActive: updated.isActive },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/finance/fee-structures/[id]. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const structure = await db.feeStructure.findUnique({ where: { id } })
    if (!structure) return fail("NOT_FOUND", "Fee structure not found", 404)

    await db.feeStructure.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "FeeStructure",
      entityId: id,
      meta: { amount: structure.amount },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
