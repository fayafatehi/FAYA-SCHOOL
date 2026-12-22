import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hashPassword } from "@/lib/auth/password"
import { ROLE_PERMISSIONS } from "@/lib/rbac"

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  locale: z.enum(["en", "ar"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(72).optional().or(z.literal("")),
  roleKeys: z.array(z.string()).optional(),
})

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "users:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user) return fail("NOT_FOUND", "User not found", 404)

    // Super admin cannot deactivate themselves (avoid lockout)
    if (body.isActive === false && user.roles.some((r) => r.role.key === "SUPER_ADMIN") && g.session.roles.includes("SUPER_ADMIN") && id === g.session.sub) {
      return fail("SELF_LOCKOUT", "You cannot deactivate your own account", 409)
    }

    const data: Record<string, unknown> = {}
    if (body.fullName) data.fullName = body.fullName
    if (body.fullNameAr !== undefined) data.fullNameAr = body.fullNameAr || null
    if (body.locale) data.locale = body.locale
    if (body.isActive !== undefined) data.isActive = body.isActive
    if (body.password) data.passwordHash = await hashPassword(body.password)

    if (body.roleKeys) {
      const validRoles = body.roleKeys.filter((k) => k in ROLE_PERMISSIONS)
      if (validRoles.length === 0) return fail("VALIDATION_ERROR", "At least one valid role is required", 422)
      const roleRecords = await db.role.findMany({ where: { key: { in: validRoles } } })
      await db.userRole.deleteMany({ where: { userId: id } })
      await db.userRole.createMany({ data: roleRecords.map((r) => ({ userId: id, roleId: r.id })) })
    }

    await db.user.update({ where: { id }, data })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "User",
      entityId: id,
      meta: { fields: Object.keys(data), roles: body.roleKeys ?? undefined, passwordReset: !!body.password },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "users:delete")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    if (id === g.session.sub) return fail("SELF_LOCKOUT", "You cannot delete your own account", 409)

    const user = await db.user.findUnique({ where: { id } })
    if (!user) return fail("NOT_FOUND", "User not found", 404)

    // Accounts are deactivated rather than hard-deleted to preserve audit trails.
    await db.user.update({ where: { id }, data: { isActive: false } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "User",
      entityId: id,
      meta: { email: user.email, mode: "deactivate" },
      ip: getClientIp(req),
    })

    return ok({ id, mode: "deactivate" })
  })
}
