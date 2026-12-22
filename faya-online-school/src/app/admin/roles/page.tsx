import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { RolesClient } from "@/components/app/roles-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function RolesPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "roles:read")) return <ForbiddenScreen />
  return <RolesClient />
}
