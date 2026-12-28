import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { WebhooksClient } from "@/components/app/webhooks-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Integrations: outbound webhook subscriptions, signed deliveries and retry log. */
export default async function WebhooksPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "webhooks:read")) return <ForbiddenScreen />

  return <WebhooksClient canManage={hasPermission(session.perms, "webhooks:manage")} />
}
