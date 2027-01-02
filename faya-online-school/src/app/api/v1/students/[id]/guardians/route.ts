import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { searchNameOnly } from "@/lib/name-search"
import { logAudit, getClientIp } from "@/lib/audit"

const addSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  relationship: z.enum(["FATHER", "MOTHER", "OTHER"]).default("FATHER"),
  phone: z.string().trim().min(5).max(30),
  email: z.string().trim().email().optional().or(z.literal("")),
  occupation: z.string().trim().max(80).optional().or(z.literal("")),
  isPrimary: z.boolean().default(false),
  custody: z.enum(["SOLE", "JOINT", "NONE"]).default("NONE"),
  isEmergency: z.boolean().default(false),
})

const patchSchema = z.object({
  guardianId: z.string(),
  isPrimary: z.boolean().optional(),
  custody: z.enum(["SOLE", "JOINT", "NONE"]).optional(),
  isEmergency: z.boolean().optional(),
  // S2: the "Block access" switch. Blocking needs a reason; unblocking clears
  // it. Custody is a separate, informational field and never blocks.
  accessBlocked: z.boolean().optional(),
  blockedReason: z.string().trim().max(300).optional().or(z.literal("")),
})

/** PATCH — update custody / primary / emergency-contact flags on a guardian link. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "guardians:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = patchSchema.parse(await req.json())

    const link = await db.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: id, guardianId: body.guardianId } } })
    if (!link) return ok(null, 404)

    // Only one primary guardian per student.
    if (body.isPrimary) {
      await db.studentGuardian.updateMany({ where: { studentId: id, id: { not: link.id } }, data: { isPrimary: false } })
    }

    // S2: blocking and unblocking. The reason is REQUIRED to block (422
    // without one) and is stored on the link only — it never goes into the
    // audit log, which records only THAT the switch changed. Unblocking
    // clears the reason, the time and the blocker.
    let blockData: Record<string, unknown> = {}
    if (body.accessBlocked !== undefined) {
      if (body.accessBlocked) {
        if (!body.blockedReason || body.blockedReason.trim().length === 0) {
          return fail("VALIDATION_ERROR", "A reason is required to block a guardian", 422)
        }
        blockData = { accessBlocked: true, blockedReason: body.blockedReason.trim(), blockedAt: new Date(), blockedById: g.session.sub }
      } else {
        blockData = { accessBlocked: false, blockedReason: null, blockedAt: null, blockedById: null }
      }
    }

    await db.studentGuardian.update({
      where: { id: link.id },
      data: {
        isPrimary: body.isPrimary ?? undefined,
        custody: body.custody ?? undefined,
        isEmergency: body.isEmergency ?? undefined,
        ...blockData,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "StudentGuardian",
      entityId: link.id,
      // The audit log says that access changed — never why. The reason stays
      // on the link, visible only to guardians:manage (S2e).
      meta: {
        studentId: id,
        isPrimary: body.isPrimary,
        custody: body.custody,
        isEmergency: body.isEmergency,
        accessBlocked: body.accessBlocked,
      },
      ip: getClientIp(req),
    })

    return ok({ id: link.id, accessBlocked: body.accessBlocked ?? undefined })
  })
}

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
        ...searchNameOnly({ fullName: body.fullName, fullNameAr: body.fullNameAr || null }),
        relationship: body.relationship,
        phone: body.phone,
        email: body.email || null,
        occupation: body.occupation || null,
      },
    })
    const link = await db.studentGuardian.create({
      data: {
        studentId: id,
        guardianId: guardian.id,
        isPrimary: body.isPrimary,
        custody: body.custody,
        isEmergency: body.isEmergency,
      },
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
