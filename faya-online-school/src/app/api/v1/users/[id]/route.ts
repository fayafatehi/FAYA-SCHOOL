import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { searchNameOnly } from "@/lib/name-search"
import { logAudit, getClientIp } from "@/lib/audit"
import { hashPassword } from "@/lib/auth/password"
import { ROLE_PERMISSIONS } from "@/lib/rbac"
import { accountEditProblem, roleChangeProblem } from "@/lib/role-rules"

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

    const currentRoles = user.roles.map((r) => r.role.key)
    const accountProblem = accountEditProblem(g.session, currentRoles)
    if (accountProblem) return fail("FORBIDDEN", accountProblem, 403)

    // Super admin cannot deactivate themselves (avoid lockout)
    if (body.isActive === false && user.roles.some((r) => r.role.key === "SUPER_ADMIN") && g.session.roles.includes("SUPER_ADMIN") && id === g.session.sub) {
      return fail("SELF_LOCKOUT", "You cannot deactivate your own account", 409)
    }

    const data: Record<string, unknown> = {}
    if (body.fullName || body.fullNameAr !== undefined) {
      Object.assign(data, searchNameOnly({ fullName: body.fullName || user.fullName, fullNameAr: body.fullNameAr ?? user.fullNameAr }))
    }
    if (body.locale) data.locale = body.locale
    if (body.isActive !== undefined) data.isActive = body.isActive
    if (body.password) data.passwordHash = await hashPassword(body.password)

    let roleIds: string[] | null = null
    if (body.roleKeys) {
      const validRoles = body.roleKeys.filter((k) => k in ROLE_PERMISSIONS)
      if (validRoles.length === 0) return fail("VALIDATION_ERROR", "At least one valid role is required", 422)
      const roleProblem = roleChangeProblem(g.session, id, currentRoles, validRoles)
      if (roleProblem) return fail("FORBIDDEN", roleProblem, 403)
      roleIds = (await db.role.findMany({ where: { key: { in: validRoles } }, select: { id: true } })).map((r) => r.id)
    }

    await db.$transaction([
      ...(roleIds
        ? [
            db.userRole.deleteMany({ where: { userId: id } }),
            db.userRole.createMany({ data: roleIds.map((roleId) => ({ userId: id, roleId })) }),
          ]
        : []),
      db.user.update({ where: { id }, data }),
    ])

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

    const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user) return fail("NOT_FOUND", "User not found", 404)
    const problem = accountEditProblem(g.session, user.roles.map((r) => r.role.key))
    if (problem) return fail("FORBIDDEN", problem, 403)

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
