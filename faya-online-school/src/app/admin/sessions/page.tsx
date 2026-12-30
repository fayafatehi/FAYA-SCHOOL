import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPermission } from "@/lib/rbac"
import { SessionsClient } from "@/components/app/sessions-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 8: live sessions administration (Zoom / Teams / Meet / Jitsi). */
export default async function SessionsPage() {
  const session = await getFreshSession()
  if (!session || !hasPermission(session.perms, "live:read")) return <ForbiddenScreen />

  const courses = await db.course.findMany({
    orderBy: { id: "desc" },
    select: { id: true, title: true, titleAr: true, teacher: { select: { fullName: true } } },
  })

  return (
    <SessionsClient
      canManage={hasPermission(session.perms, "live:manage")}
      courses={courses.map((c) => ({
        id: c.id,
        title: c.title,
        titleAr: c.titleAr,
        teacherName: c.teacher?.fullName ?? null,
      }))}
    />
  )
}
