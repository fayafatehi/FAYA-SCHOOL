import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { canReadStudent, studentAccess } from "@/lib/student-access"

const KINDS = ["PROJECT", "ARTWORK", "COMPETITION", "CERTIFICATE", "READING", "OTHER"] as const

const createSchema = z.object({
  kind: z.enum(KINDS).default("OTHER"),
  title: z.string().trim().min(1).max(120),
  titleAr: z.string().trim().max(120).optional().or(z.literal("")),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  descriptionAr: z.string().trim().max(2000).optional().or(z.literal("")),
  url: z.string().trim().max(500).optional().or(z.literal("")),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/v1/students/[id]/portfolio — the digital portfolio (students:read:
 * staff see everyone, students themselves, parents their children). */
export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    // studentAccess gives staff with students:read everyone, students
    // themselves and parents their children — everyone else nothing.
    if (!canReadStudent(await studentAccess(g.session, "students:read"), id)) return fail("FORBIDDEN", "Not your child", 403)

    const items = await db.portfolioItem.findMany({
      where: { studentId: id },
      orderBy: { date: "desc" },
      select: {
        id: true, kind: true, title: true, titleAr: true, description: true, descriptionAr: true,
        url: true, date: true, createdAt: true,
        createdBy: { select: { fullName: true, fullNameAr: true } },
      },
    })
    return ok({
      items: items.map((i) => ({
        id: i.id,
        kind: i.kind,
        title: i.title,
        titleAr: i.titleAr,
        description: i.description,
        descriptionAr: i.descriptionAr,
        url: i.url,
        date: i.date,
        createdByName: i.createdBy.fullName,
        createdByNameAr: i.createdBy.fullNameAr,
      })),
    })
  })
}

/** POST /api/v1/students/[id]/portfolio — add a portfolio item (portfolio:manage:
 * teachers and school management document achievements). */
export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "portfolio:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = createSchema.parse(await req.json())

    const student = await db.student.findUnique({ where: { id }, select: { id: true, schoolId: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const item = await db.portfolioItem.create({
      data: {
        studentId: id,
        kind: body.kind,
        title: body.title,
        titleAr: body.titleAr || null,
        description: body.description || null,
        descriptionAr: body.descriptionAr || null,
        url: body.url || null,
        date: new Date(`${body.date}T00:00:00.000Z`),
        createdById: g.session.sub,
      },
      select: { id: true, kind: true, title: true, date: true },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "PortfolioItem", entityId: item.id, meta: { studentId: id, kind: body.kind }, ip: getClientIp(req) })
    return ok(item, 201)
  })
}
