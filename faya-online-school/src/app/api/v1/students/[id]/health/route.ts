import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

// S3: the student's health card lives behind its own door. bloodType and
// medicalNotes leave the server ONLY here — a reader holds health:read and
// every open is written to the audit log (who, when, which student — never
// the content). Writing needs health:manage. The general student routes
// never carry these fields any more, so saving a student's other data cannot
// empty them, and an admission officer who typed them once at registration
// cannot read them back.

const updateSchema = z.object({
  bloodType: z.string().trim().max(5).optional().or(z.literal("")),
  medicalNotes: z.string().trim().max(500).optional().or(z.literal("")),
})

/** GET /api/v1/students/[id]/health — the health card (health:read). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "health:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({
      where: { id },
      select: { id: true, bloodType: true, medicalNotes: true },
    })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    // Audit: somebody opened the health card. The log says who, when and for
    // which student — never what the card says.
    await logAudit({
      userId: g.session.sub,
      action: "READ",
      entity: "StudentHealth",
      entityId: student.id,
      meta: null,
      ip: getClientIp(req),
    })

    return ok({ studentId: student.id, bloodType: student.bloodType, medicalNotes: student.medicalNotes })
  })
}

/** PUT /api/v1/students/[id]/health — update the health card (health:manage). */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "health:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const data: Record<string, unknown> = {}
    if (body.bloodType !== undefined) data.bloodType = body.bloodType || null
    if (body.medicalNotes !== undefined) data.medicalNotes = body.medicalNotes || null

    await db.student.update({ where: { id }, data })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "StudentHealth",
      entityId: id,
      meta: { fields: Object.keys(data) },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
