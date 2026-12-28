import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { TransportClient } from "@/components/app/transport-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 7: transportation administration (vehicles, routes, student assignments). */
export default async function TransportPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "transport:read")) return <ForbiddenScreen />

  return <TransportClient canManage={hasPermission(session.perms, "transport:manage")} />
}
