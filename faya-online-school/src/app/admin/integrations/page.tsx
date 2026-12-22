import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { IntegrationsClient } from "@/components/app/integrations-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export default async function IntegrationsPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "notify:read")) return <ForbiddenScreen />

  return (
    <IntegrationsClient
      canManage={hasPermission(session.perms, "integrations:manage")}
      canSend={hasPermission(session.perms, "notify:send")}
    />
  )
}
