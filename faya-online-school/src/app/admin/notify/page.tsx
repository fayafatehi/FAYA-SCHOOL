import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { NotifyCenterClient } from "@/components/app/notify-center-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 8: notification center (broadcasts, bilingual templates, delivery history). */
export default async function NotifyPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "notify:read")) return <ForbiddenScreen />

  // Classes for the CLASS audience picker. Loaded server-side (like the LMS
  // page) instead of via /api/v1/classes because ACCOUNTANT / HR_MANAGER hold
  // notify:send without classes:read and would get a 403 from the client fetch.
  const classes = await db.classRoom.findMany({
    where: { isActive: true },
    orderBy: [{ gradeLevel: { level: "asc" } }, { section: "asc" }],
    select: { id: true, name: true, nameAr: true },
  })

  return <NotifyCenterClient canSend={hasPermission(session.perms, "notify:send")} classes={classes} />
}
