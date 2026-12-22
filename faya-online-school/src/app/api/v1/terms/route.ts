import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

/** GET /api/v1/terms?academicYearId? — term list for portal pickers (any session). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const academicYearId = url.searchParams.get("academicYearId")
    const terms = await db.term.findMany({
      where: academicYearId ? { academicYearId } : undefined,
      orderBy: [{ isActive: "desc" }, { startDate: "asc" }],
      select: { id: true, name: true, nameAr: true, startDate: true, endDate: true, isActive: true },
    })
    return ok({ items: terms })
  })
}

const createSchema = z.object({
  academicYearId: z.string(),
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).optional().or(z.literal("")),
  startDate: z.string(),
  endDate: z.string(),
  isActive: z.boolean().default(false),
})

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    if (body.isActive) {
      await db.term.updateMany({ where: { academicYearId: body.academicYearId }, data: { isActive: false } })
    }
    const term = await db.term.create({
      data: {
        academicYearId: body.academicYearId,
        name: body.name,
        nameAr: body.nameAr || body.name,
        startDate: new Date(body.startDate),
        endDate: new Date(body.endDate),
        isActive: body.isActive,
      },
    })
    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Term", entityId: term.id, ip: getClientIp(req) })
    return ok({ id: term.id }, 201)
  })
}

const updateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  nameAr: z.string().trim().max(60).optional().or(z.literal("")),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isActive: z.boolean().optional(),
})

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return fail("VALIDATION_ERROR", "id is required", 422)

    const body = updateSchema.parse(await req.json())
    const term = await db.term.findUnique({ where: { id } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)

    if (body.isActive) {
      await db.term.updateMany({ where: { academicYearId: term.academicYearId }, data: { isActive: false } })
    }
    const data: Record<string, unknown> = {}
    if (body.name) data.name = body.name
    if (body.nameAr !== undefined) data.nameAr = body.nameAr || body.name || term.name
    if (body.startDate) data.startDate = new Date(body.startDate)
    if (body.endDate) data.endDate = new Date(body.endDate)
    if (body.isActive !== undefined) data.isActive = body.isActive

    await db.term.update({ where: { id }, data })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Term", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return fail("VALIDATION_ERROR", "id is required", 422)

    const term = await db.term.findUnique({ where: { id }, include: { _count: { select: { exams: true, gradeRecords: true } } } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)
    if (term._count.exams > 0 || term._count.gradeRecords > 0) {
      return fail("IN_USE", "Term has exams or grades recorded", 409)
    }

    await db.term.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "Term", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}
