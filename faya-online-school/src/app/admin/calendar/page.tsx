import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { CalendarClient } from "@/components/app/calendar-client"
import { ForbiddenScreen } from "@/components/app/forbidden"


export default async function CalendarPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "calendar:read")) return <ForbiddenScreen />
  return <CalendarClient canManage={hasPermission(session.perms, "calendar:manage")} />
}
