import { db } from "@/lib/prisma"
import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { UsersClient } from "@/components/app/users-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function UsersPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "users:read")) return <ForbiddenScreen />

  const roles = await db.role.findMany({ orderBy: { key: "asc" }, select: { key: true, name: true, nameAr: true } })

  return (
    <UsersClient
      allRoles={roles}
      can={{
        create: hasPermission(session.perms, "users:create"),
        update: hasPermission(session.perms, "users:update"),
        delete: hasPermission(session.perms, "users:delete"),
      }}
    />
  )
}
