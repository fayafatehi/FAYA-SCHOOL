import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { CalendarClient } from "@/components/app/calendar-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

export const instant = false

export default async function CalendarPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "calendar:read")) return <ForbiddenScreen />
  return <CalendarClient canManage={hasPermission(session.perms, "calendar:manage")} />
}
