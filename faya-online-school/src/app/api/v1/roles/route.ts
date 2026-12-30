import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { PERMISSIONS, ROLE_PERMISSIONS } from "@/lib/rbac"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "roles:read")
    if (isGuardFailure(g)) return g.response

    const roles = await db.role.findMany({
      orderBy: { key: "asc" },
      include: { permissions: { include: { permission: { select: { key: true } } } }, _count: { select: { users: true } } },
    })

    return ok({
      catalog: PERMISSIONS,
      roles: roles.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        nameAr: r.nameAr,
        description: r.description,
        isSystem: r.isSystem,
        userCount: r._count.users,
        // S4: the effective matrix ALWAYS comes from the code — the database
        // links are not what the server enforces, so the screen must not
        // show them.
        permissionKeys:
          ROLE_PERMISSIONS[r.key] === "*"
            ? PERMISSIONS.map((p) => p.key)
            : (ROLE_PERMISSIONS[r.key] as string[] | undefined) ?? [],
        permissionsSource: "rbac.ts (read-only)",
      })),
    })
  })
}
