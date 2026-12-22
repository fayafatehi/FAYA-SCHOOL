import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const [activeYear, activeTerm] = await Promise.all([
      db.academicYear.findFirst({ where: { isActive: true } }),
      db.term.findFirst({ where: { isActive: true } }),
    ])

    return ok({ school, activeYear, activeTerm })
  })
}

const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().min(2).max(120).optional(),
  timezone: z.string().trim().max(50).optional(),
  defaultLocale: z.enum(["en", "ar"]).optional(),
  address: z.string().trim().max(200).optional().or(z.literal("")),
  addressAr: z.string().trim().max(200).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
})

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:manage")
    if (isGuardFailure(g)) return g.response

    const body = updateSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const data: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body)) {
      if (v !== undefined) data[k] = v === "" ? null : v
    }

    const updated = await db.school.update({ where: { id: school.id }, data })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "School",
      entityId: school.id,
      meta: { fields: Object.keys(data) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}
