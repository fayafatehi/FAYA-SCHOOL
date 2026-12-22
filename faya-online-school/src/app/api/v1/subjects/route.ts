import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  code: z.string().trim().min(1).max(10).toUpperCase(),
  name: z.string().trim().min(1).max(80),
  nameAr: z.string().trim().min(1).max(80),
  weeklyHours: z.number().int().min(1).max(20).default(2),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "subjects:read")
    if (isGuardFailure(g)) return g.response
    const subjects = await db.subject.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { classSubjects: true } } } })
    return ok(subjects)
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "subjects:manage")
    if (isGuardFailure(g)) return g.response
    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return ok(null, 500)

    const subject = await db.subject.create({
      data: { schoolId: school.id, code: body.code, name: body.name, nameAr: body.nameAr, weeklyHours: body.weeklyHours },
    })
    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Subject", entityId: subject.id, meta: { code: body.code }, ip: getClientIp(req) })
    return ok({ id: subject.id }, 201)
  })
}

const updateSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1).max(80).optional(),
  nameAr: z.string().trim().min(1).max(80).optional(),
  weeklyHours: z.number().int().min(1).max(20).optional(),
  isActive: z.boolean().optional(),
})

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "subjects:manage")
    if (isGuardFailure(g)) return g.response
    const body = updateSchema.parse(await req.json())
    const { id, ...rest } = body
    const data: Record<string, unknown> = {}
    if (rest.name) data.name = rest.name
    if (rest.nameAr) data.nameAr = rest.nameAr
    if (rest.weeklyHours !== undefined) data.weeklyHours = rest.weeklyHours
    if (rest.isActive !== undefined) data.isActive = rest.isActive
    await db.subject.update({ where: { id }, data })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Subject", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "subjects:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return ok(null, 422)

    const subject = await db.subject.findUnique({ where: { id }, include: { _count: { select: { classSubjects: true, exams: true } } } })
    if (!subject) return ok(null, 404)
    if (subject._count.classSubjects > 0 || subject._count.exams > 0) {
      // deactivate instead of delete when referenced
      await db.subject.update({ where: { id }, data: { isActive: false } })
      await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Subject", entityId: id, meta: { deactivated: true }, ip: getClientIp(req) })
      return ok({ id, deactivated: true })
    }
    await db.subject.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "Subject", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}
