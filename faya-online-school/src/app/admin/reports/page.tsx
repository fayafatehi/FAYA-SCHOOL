import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasAnyPermission } from "@/lib/rbac"
import { ReportsClient } from "@/components/app/reports-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function ReportsPage() {
  const session = await getFreshSession()
  if (!session || !hasAnyPermission(session.perms, ["students:export", "attendance:export", "finance:export", "reports:read", "staff:read"])) {
    return <ForbiddenScreen />
  }
  return <ReportsClient />
}
