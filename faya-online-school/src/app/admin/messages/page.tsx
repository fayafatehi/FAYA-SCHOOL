import { getFreshSession } from "@/lib/auth/fresh-session"
import { canReviewMessages } from "@/lib/message-review"
import { MessagesReviewClient } from "@/components/app/messages-review-client"
import { ForbiddenScreen } from "@/components/app/forbidden"

/** K3: the message review screen — SCHOOL_ADMIN and PRINCIPAL accounts only
 *  (the role keys, not "*" alone). The page checks before it reads. */
export default async function MessagesReviewPage() {
  const session = await getFreshSession()
  if (!session || !canReviewMessages(session.roles)) return <ForbiddenScreen />
  return <MessagesReviewClient />
}
