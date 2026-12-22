import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const addSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  relationship: z.enum(["FATHER", "MOTHER", "OTHER"]).default("FATHER"),
  phone: z.string().trim().min(5).max(30),
  email: z.string().trim().email().optional().or(z.literal("")),
  occupation: z.string().trim().max(80).optional().or(z.literal("")),
  isPrimary: z.boolean().default(false),
})

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "guardians:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const body = addSchema.parse(await req.json())
    const student = await db.student.findUnique({ where: { id } })
    if (!student) return ok(null, 404)

    const guardian = await db.guardian.create({
      data: {
        fullName: body.fullName,
        fullNameAr: body.fullNameAr || null,
        relationship: body.relationship,
        phone: body.phone,
        email: body.email || null,
        occupation: body.occupation || null,
      },
    })
    const link = await db.studentGuardian.create({
      data: { studentId: id, guardianId: guardian.id, isPrimary: body.isPrimary },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Guardian",
      entityId: guardian.id,
      meta: { studentId: id },
      ip: getClientIp(req),
    })

    return ok({ id: link.id }, 201)
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "guardians:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const url = new URL(req.url)
    const gid = url.searchParams.get("guardianId")
    if (!gid) return ok(null, 400)

    await db.studentGuardian.deleteMany({ where: { studentId: id, guardianId: gid } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Guardian",
      entityId: gid,
      meta: { studentId: id },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
