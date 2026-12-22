import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const updateSchema = z.object({
  name: z.string().trim().min(4).max(20).optional(),
  nameAr: z.string().trim().max(20).optional().or(z.literal("")),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isActive: z.boolean().optional(),
})

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const existing = await db.academicYear.findUnique({ where: { id } })
    if (!existing) return fail("NOT_FOUND", "Academic year not found", 404)

    if (body.isActive) {
      await db.academicYear.updateMany({ data: { isActive: false } })
    }

    const data: Record<string, unknown> = {}
    if (body.name) data.name = body.name
    if (body.nameAr !== undefined) data.nameAr = body.nameAr || body.name || existing.name
    if (body.startDate) data.startDate = new Date(body.startDate)
    if (body.endDate) data.endDate = new Date(body.endDate)
    if (body.isActive !== undefined) data.isActive = body.isActive

    const year = await db.academicYear.update({ where: { id }, data })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "AcademicYear", entityId: id, meta: data.isActive ? { activated: true } : undefined, ip: getClientIp(req) })
    return ok({ id: year.id })
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const year = await db.academicYear.findUnique({ where: { id }, include: { _count: { select: { classes: true, enrollments: true } } } })
    if (!year) return fail("NOT_FOUND", "Academic year not found", 404)
    if (year._count.classes > 0 || year._count.enrollments > 0) {
      return fail("IN_USE", "Academic year has classes or enrollments and cannot be deleted", 409)
    }

    await db.academicYear.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "AcademicYear", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}
