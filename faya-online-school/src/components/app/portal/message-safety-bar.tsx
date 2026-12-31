"use client"

import Link from "next/link"
import { ShieldAlert } from "lucide-react"

import { useT } from "@/components/app/locale-provider"

/**
 * K3: the notice above every message box — "the school can read these
 * messages when it needs to" — and, for a received message, the one-tap
 * "Report this message" that opens the concern form with the message
 * attached by its id. The sender is never told.
 */
export function MessageReviewNotice() {
  const t = useT()
  return (
    <p className="text-muted-foreground flex items-center gap-1.5 text-xs" data-testid="message-review-notice">
      <ShieldAlert className="size-3.5" />
      {t.messageReview.notice}
    </p>
  )
}

export function MessageReportButton({ messageId }: { messageId: string }) {
  const t = useT()
  return (
    <Link
      href={`/safety/report?message=${messageId}`}
      className="text-destructive inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
      data-testid="message-report-button"
    >
      <ShieldAlert className="size-4" />
      {t.messageReview.report}
    </Link>
  )
}
