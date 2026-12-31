import { getFreshSession } from "@/lib/auth/fresh-session"
import { consentsScope } from "@/lib/consents"
import { ConsentsListClient } from "@/components/app/consents-list-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** K2: the school's consents list — who has not answered, by class. The page
 *  checks the STAFF roles before it reads anything. */
export default async function ConsentsListPage() {
  const session = await getFreshSession()
  if (!session) return <ForbiddenScreen />
  const scope = await consentsScope({ sub: session.sub, roles: session.roles })
  if (scope.scope === "REFUSED") return <ForbiddenScreen />
  return <ConsentsListClient />
}
