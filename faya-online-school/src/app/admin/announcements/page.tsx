import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { AnnouncementsClient } from "@/components/app/announcements-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function AnnouncementsPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "announcements:read")) return <ForbiddenScreen />
  return <AnnouncementsClient canManage={hasPermission(session.perms, "announcements:manage")} />
}
