import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { AnnouncementsClient } from "@/components/app/announcements-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function AnnouncementsPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "announcements:read")) return <ForbiddenScreen />
  return <AnnouncementsClient canManage={hasPermission(session.perms, "announcements:manage")} />
}
