import { getFreshSession } from "@/lib/auth/fresh-session"
import { staffHasPermission } from "@/lib/student-access"
import { ConsentsListClient } from "@/components/app/consents-list-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** K2: the school's consents list — who has not answered, by class. The page
 *  checks the STAFF roles before it reads anything. */
export default async function ConsentsListPage() {
  const session = await getFreshSession()
  if (!session || !staffHasPermission(session.roles, "students:read")) return <ForbiddenScreen />
  return <ConsentsListClient />
}
