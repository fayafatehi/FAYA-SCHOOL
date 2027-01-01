import { getFreshSession } from "@/lib/auth/fresh-session"
import { staffHasPermission } from "@/lib/student-access"
import { ImportClient } from "@/components/app/import-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

// T3: the import screen — the menu item shows for anybody who can run at
// least one kind, and the screen itself shows only theirs.
export default async function ImportPage() {
  const session = await getFreshSession()
  if (!session) return <ForbiddenScreen />
  const can = {
    classes: staffHasPermission(session.roles, "classes:manage"),
    fees: staffHasPermission(session.roles, "finance:manage"),
    staff: staffHasPermission(session.roles, "staff:create"),
    students: staffHasPermission(session.roles, "students:create"),
    guardians: staffHasPermission(session.roles, "guardians:manage"),
  }
  if (!Object.values(can).some(Boolean)) return <ForbiddenScreen />
  return <ImportClient can={can} />
}
