import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { RolesClient } from "@/components/app/roles-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function RolesPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "roles:read")) return <ForbiddenScreen />
  return <RolesClient />
}
