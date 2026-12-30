import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { OnlinePaymentsClient } from "@/components/app/online-payments-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export default async function OnlinePaymentsPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "finance:read")) return <ForbiddenScreen />

  return <OnlinePaymentsClient canManage={hasPermission(session.perms, "finance:manage")} />
}
