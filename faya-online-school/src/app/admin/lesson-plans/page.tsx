import { getFreshSession } from "@/lib/auth/fresh-session"
import { hasPortalAdminRole } from "@/lib/portal"
import { staffHasPermission } from "@/lib/student-access"
import { LessonPlansAdminClient } from "@/components/app/lesson-plans-admin"
import { ForbiddenScreen } from "@/components/app/forbidden"

// D4 — the read list for every lesson plan: a portal admin may open every
// plan, and this screen finally shows them, filterable by class and date.
export default async function LessonPlansPage() {
  const session = await getFreshSession()
  if (!session || !(staffHasPermission(session.roles, "academic:read") && hasPortalAdminRole(session.roles))) {
    return <ForbiddenScreen />
  }
  return <LessonPlansAdminClient />
}
