import { getSession } from "@/lib/auth/session"
import { hasPermission } from "@/lib/rbac"
import { LibraryClient } from "@/components/app/library-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** Phase 7: library administration (catalog, borrowing, returns, fines). */
export default async function LibraryPage() {
  const session = await getSession()
  if (!session || !hasPermission(session.perms, "library:read")) return <ForbiddenScreen />

  return <LibraryClient canManage={hasPermission(session.perms, "library:manage")} />
}
