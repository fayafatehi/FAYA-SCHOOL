import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { hasPortalAdminRole } from "@/lib/portal"
import { staffHasPermission } from "@/lib/student-access"
import { AchievementsAdminClient } from "@/components/app/achievements-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export default async function AchievementsPage() {
  const session = await getFreshSession()
  // Anyone who can read the academic setup or manage a portfolio may open the
  // screen; write actions are gated per tab inside the client.
  if (!session || !(staffHasPermission(session.roles, "academic:read"))) {
    return <ForbiddenScreen />
  }

  return (
    <AchievementsAdminClient
      // D3 — what each button may do, exactly what the API allows:
      //  - giving and taking back badges BY HAND is the portal admins' rule
      //    (a principal included) plus a teacher of the student's current
      //    class — on this admin screen that is the portal admins;
      //  - defining badges and running the sync stays academic:manage;
      //  - deleting any portfolio item is a portal admin's right.
      canAwardBadges={hasPortalAdminRole(session.roles)}
      canManageBadges={hasPermission(session.perms, "academic:manage")}
      canDeletePortfolio={hasPortalAdminRole(session.roles)}
    />
  )
}
