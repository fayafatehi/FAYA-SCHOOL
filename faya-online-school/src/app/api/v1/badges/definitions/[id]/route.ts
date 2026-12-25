import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { BADGE_RULES } from "@/lib/badges"

const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  nameAr: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  descriptionAr: z.string().trim().max(300).nullable().optional(),
  icon: z.string().trim().min(1).max(8).optional(),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  rule: z.enum(BADGE_RULES).nullable().optional(),
  threshold: z.number().int().positive().max(1_000_000).nullable().optional(),
  isActive: z.boolean().optional(),
})

type Ctx = { params: Promise<{ id: string }> }

/** PATCH /api/v1/badges/definitions/[id] — edit a badge (academic:manage). */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const definition = await db.badgeDefinition.findUnique({ where: { id } })
    if (!definition) return fail("NOT_FOUND", "Badge not found", 404)

    // Consistency: a rule badge needs a threshold, a manual badge none.
    const rule = body.rule !== undefined ? body.rule : definition.rule
    const threshold = body.threshold !== undefined ? body.threshold : definition.threshold
    if ((rule && !threshold) || (!rule && threshold)) {
      return fail("VALIDATION_ERROR", "A rule badge needs a threshold and a manual badge must not have one", 422)
    }

    const updated = await db.badgeDefinition.update({ where: { id }, data: body })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "BadgeDefinition", entityId: id, meta: { code: updated.code }, ip: getClientIp(req) })
    return ok(updated)
  })
}

/** DELETE /api/v1/badges/definitions/[id] — delete a badge (academic:manage).
 * Refuses while students still hold it: deactivate instead, history stays. */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const definition = await db.badgeDefinition.findUnique({ where: { id }, select: { id: true, code: true, _count: { select: { studentBadges: true } } } })
    if (!definition) return fail("NOT_FOUND", "Badge not found", 404)
    if (definition._count.studentBadges > 0) {
      return fail("DUPLICATE", `Badge still held by ${definition._count.studentBadges} students — deactivate it instead`, 409)
    }

    await db.badgeDefinition.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "BadgeDefinition", entityId: id, meta: { code: definition.code }, ip: getClientIp(req) })
    return ok({ deleted: true })
  })
}
