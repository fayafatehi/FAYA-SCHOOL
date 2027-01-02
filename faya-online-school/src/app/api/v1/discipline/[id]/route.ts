import { z } from "zod"
import { PORTAL_ADMIN_ROLES } from "@/lib/portal"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  severity: z.enum(["MINOR", "MODERATE", "SEVERE"]).optional(),
  category: z.enum(["DISRUPTION", "UNIFORM", "ABSENCE", "FIGHTING", "LATE", "ACADEMIC", "OTHER"]).optional(),
  description: z.string().trim().min(3).max(500).optional(),
  action: z.string().trim().max(300).optional().or(z.literal("")),
  parentNotified: z.boolean().optional(),
})

const ADMIN_ROLES = new Set<string>(PORTAL_ADMIN_ROLES)

/** PATCH /api/v1/discipline/[id] — teachers edit their own records; admins edit any. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "discipline:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const record = await db.disciplineRecord.findUnique({ where: { id } })
    if (!record) return fail("NOT_FOUND", "Record not found", 404)
    if (!ADMIN_ROLES.has(g.session.roles[0]) && record.reportedById !== g.session.sub) {
      return fail("FORBIDDEN", "You can only edit records you reported", 403)
    }

    const body = patchSchema.parse(await req.json())
    const updated = await db.disciplineRecord.update({
      where: { id },
      data: {
        severity: body.severity ?? undefined,
        category: body.category ?? undefined,
        description: body.description ?? undefined,
        action: body.action !== undefined ? body.action || null : undefined,
        parentNotified: body.parentNotified ?? undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "DisciplineRecord",
      entityId: id,
      meta: { studentId: record.studentId },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE — admins only; retention requires explicit removal rights. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const record = await db.disciplineRecord.findUnique({ where: { id } })
    if (!record) return fail("NOT_FOUND", "Record not found", 404)

    await db.disciplineRecord.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "DisciplineRecord",
      entityId: id,
      meta: { studentId: record.studentId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
