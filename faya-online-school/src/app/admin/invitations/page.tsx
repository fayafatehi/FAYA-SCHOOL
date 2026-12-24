import { ForbiddenScreen } from "@/components/app/forbidden"
import { InvitationsClient } from "@/components/app/invitations-client"
import { getSession } from "@/lib/auth/session"
import { canInvite, INVITATION_KINDS } from "@/lib/invitations"

export default async function InvitationsPage() {
  const session = await getSession()
  if (!session || !INVITATION_KINDS.some((k) => canInvite(session.perms, k))) return <ForbiddenScreen />
  return <InvitationsClient />
}
