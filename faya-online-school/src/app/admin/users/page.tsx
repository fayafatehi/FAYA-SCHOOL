import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { canGrantRole } from "@/lib/role-rules"
import { UsersClient } from "@/components/app/users-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function UsersPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "users:read")) return <ForbiddenScreen />

  const roles = await db.role.findMany({ orderBy: { key: "asc" }, select: { key: true, name: true, nameAr: true } })

  return (
    <UsersClient
      allRoles={roles.map((r) => ({ ...r, canGrant: canGrantRole(session.roles, r.key) }))}
      me={{ id: session.sub, isSuperAdmin: session.roles.includes("SUPER_ADMIN") }}
      can={{
        create: hasPermission(session.perms, "users:create"),
        update: hasPermission(session.perms, "users:update"),
        delete: hasPermission(session.perms, "users:delete"),
      }}
    />
  )
}
