import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const KINDS = ["PROJECT", "ARTWORK", "COMPETITION", "CERTIFICATE", "READING", "OTHER"] as const

const updateSchema = z.object({
  kind: z.enum(KINDS).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  titleAr: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  descriptionAr: z.string().trim().max(2000).nullable().optional(),
  url: z.string().trim().max(500).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

type Ctx = { params: Promise<{ id: string; itemId: string }> }

/** PATCH /api/v1/students/[id]/portfolio/[itemId] — edit a portfolio item (portfolio:manage). */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "portfolio:manage")
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const item = await db.portfolioItem.findUnique({ where: { id: itemId }, select: { id: true, studentId: true } })
    if (!item || item.studentId !== id) return fail("NOT_FOUND", "Portfolio item not found", 404)

    const updated = await db.portfolioItem.update({
      where: { id: itemId },
      data: {
        ...(body.kind ? { kind: body.kind } : {}),
        ...(body.title ? { title: body.title } : {}),
        ...(body.titleAr !== undefined ? { titleAr: body.titleAr || null } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.descriptionAr !== undefined ? { descriptionAr: body.descriptionAr || null } : {}),
        ...(body.url !== undefined ? { url: body.url || null } : {}),
        ...(body.date ? { date: new Date(`${body.date}T00:00:00.000Z`) } : {}),
      },
      select: { id: true, kind: true, title: true, titleAr: true, date: true },
    })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "PortfolioItem", entityId: itemId, meta: { studentId: id }, ip: getClientIp(req) })
    return ok(updated)
  })
}

/** DELETE /api/v1/students/[id]/portfolio/[itemId] — remove a portfolio item (portfolio:manage). */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "portfolio:manage")
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params

    const item = await db.portfolioItem.findUnique({ where: { id: itemId }, select: { id: true, studentId: true, title: true } })
    if (!item || item.studentId !== id) return fail("NOT_FOUND", "Portfolio item not found", 404)

    await db.portfolioItem.delete({ where: { id: itemId } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "PortfolioItem", entityId: itemId, meta: { studentId: id, title: item.title }, ip: getClientIp(req) })
    return ok({ deleted: true })
  })
}
