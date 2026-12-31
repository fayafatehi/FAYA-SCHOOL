import { getFreshSession } from "@/lib/auth/fresh-session"
import { namedConcernRole } from "@/lib/concern-access"
import { ConcernsClient } from "@/components/app/concerns-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/**
 * K1: the concerns inbox. The page checks WHO the caller is BEFORE it reads
 * anything — the redirect in the admin layout does not protect a page, and
 * no role alone opens this screen: only the two named people, plus the
 * principal (whose list is scoped server-side to the reports routed to
 * them). The page itself reads no reports; the inbox API scopes the data.
 */
export default async function ConcernsPage() {
  const session = await getFreshSession()
  if (!session) return <ForbiddenScreen />

  const named = await namedConcernRole(session.sub)
  const allowed = Boolean(named) || session.roles.includes("PRINCIPAL")
  if (!allowed) return <ForbiddenScreen />

  return <ConcernsClient />
}
