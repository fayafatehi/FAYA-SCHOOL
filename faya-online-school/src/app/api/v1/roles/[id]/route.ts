import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { PERMISSIONS, hasPermission } from "@/lib/rbac"
import { SUPER_ADMIN } from "@/lib/role-rules"

const updateSchema = z.object({
  permissionKeys: z.array(z.string()).min(0),
})

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "roles:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const body = updateSchema.parse(await req.json())
    const role = await db.role.findUnique({ where: { id } })
    if (!role) return fail("NOT_FOUND", "Role not found", 404)

    const validKeys = body.permissionKeys.filter((k) => PERMISSIONS.some((p) => p.key === k))

    // The same rule as for accounts: not your own role, not the super
    // administrator's, and nothing you cannot do yourself.
    const isSuper = g.session.roles.includes(SUPER_ADMIN)
    if (!isSuper && (role.key === SUPER_ADMIN || g.session.roles.includes(role.key))) {
      return fail("FORBIDDEN", "You cannot change this role", 403)
    }
    const tooStrong = validKeys.filter((k) => !hasPermission(g.session.perms, k))
    if (tooStrong.length > 0) {
      return fail("FORBIDDEN", `You cannot grant permissions you do not hold: ${tooStrong.join(", ")}`, 403)
    }

    const permRecords = await db.permission.findMany({ where: { key: { in: validKeys } } })

    await db.rolePermission.deleteMany({ where: { roleId: id } })
    await db.rolePermission.createMany({ data: permRecords.map((p) => ({ roleId: id, permissionId: p.id })) })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Role",
      entityId: id,
      meta: { permissions: validKeys.length },
      ip: getClientIp(req),
    })

    return ok({ id, permissions: validKeys.length })
  })
}
