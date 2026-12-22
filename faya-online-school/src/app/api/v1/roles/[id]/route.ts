import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { PERMISSIONS } from "@/lib/rbac"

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
