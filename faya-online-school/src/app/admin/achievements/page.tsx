import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { AchievementsAdminClient } from "@/components/app/achievements-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export default async function AchievementsPage() {
  const session = await getSession()
  // Anyone who can read the academic setup or manage a portfolio may open the
  // screen; write actions are gated per tab inside the client.
  if (!session || !(staffHasPermission(session.roles, "academic:read") || staffHasPermission(session.roles, "portfolio:manage"))) {
    return <ForbiddenScreen />
  }

  return (
    <AchievementsAdminClient
      canManageBadges={hasPermission(session.perms, "academic:manage")}
      canPortfolio={hasPermission(session.perms, "portfolio:manage")}
    />
  )
}
