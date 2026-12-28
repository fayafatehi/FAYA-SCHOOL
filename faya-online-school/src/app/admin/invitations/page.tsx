import { ForbiddenScreen } from "@/components/app/forbidden"
import { InvitationsClient } from "@/components/app/invitations-client"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { canInvite, INVITATION_KINDS } from "@/lib/invitations"

export default async function InvitationsPage() {
  const session = await getFreshSession()
  if (!session || !INVITATION_KINDS.some((k) => canInvite(session.perms, k))) return <ForbiddenScreen />
  return <InvitationsClient />
}
