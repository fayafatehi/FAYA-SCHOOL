import { getSession } from "@/lib/auth/session"
import { hasAnyPermission } from "@/lib/rbac"
import { ReportsClient } from "@/components/app/reports-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function ReportsPage() {
  const session = await getSession()
  if (!session || !hasAnyPermission(session.perms, ["students:export", "attendance:export", "finance:export", "reports:read", "staff:read"])) {
    return <ForbiddenScreen />
  }
  return <ReportsClient />
}
