"use client"

import Link from "next/link"
import { useState } from "react"
import { Bell, CheckCheck } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { PortalEmpty, PortalError, PortalLoading } from "@/components/app/portal/portal-shell"
import { useLocale, useT } from "@/components/app/locale-provider"
import {
  DateText,
  pick,
  type NotificationItem,
} from "@/components/app/portal/student-shared"

/**
 * Notifications: bell chip (unread count) + slide-over listing with
 * mark-all-read and per-item read on click.
 */
export function StudentNotifications({
  data,
  loading,
  error,
  refetch,
  fallbackCount = 0,
}: {
  data: NotificationItem[]
  loading: boolean
  error: string | null
  refetch: () => void
  fallbackCount?: number
}) {
  const t = useT()
  const n = t.notifications
  const { locale, dir } = useLocale()
  const [open, setOpen] = useState(false)

  const unread = data.length > 0 || error === null ? data.filter((x) => !x.readAt).length : fallbackCount

  async function markRead(id: string) {
    try {
      const res = await fetch(`/api/v1/notifications/${id}/read`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      if (!res.ok) throw new Error(`Request failed (${res.status})`)
      refetch()
    } catch {
      toast.error(t.common.errorGeneric)
    }
  }

  async function markAllRead() {
    try {
      const res = await fetch("/api/v1/notifications/read-all", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      if (!res.ok) throw new Error(`Request failed (${res.status})`)
      toast.success(t.common.saved)
      refetch()
    } catch {
      toast.error(t.common.errorGeneric)
    }
  }

  return (
    <>
      <Button variant="ghost" size="icon" className="relative" aria-label={n.title} onClick={() => setOpen(true)}>
        <Bell className="size-4" />
        {unread > 0 && (
          <span className="bg-destructive absolute end-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={dir === "rtl" ? "left" : "right"} className="flex w-full flex-col gap-0 sm:max-w-sm p-0">
          <SheetHeader className="border-b p-4">
            <SheetTitle className="flex items-center justify-between gap-2">
              <span>{n.title}</span>
              {unread > 0 && (
                <Button size="sm" variant="outline" onClick={() => void markAllRead()}>
                  <CheckCheck className="size-3.5" /> {n.markAllRead}
                </Button>
              )}
            </SheetTitle>
            <SheetDescription>
              {n.unread.replace("{count}", String(unread))}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-4">
            {loading ? (
              <PortalLoading rows={4} />
            ) : error ? (
              <PortalError message={error} onRetry={refetch} />
            ) : data.length === 0 ? (
              <PortalEmpty title={n.noNotifications} />
            ) : (
              <ul className="space-y-2">
                {data.map((item) => {
                  const unreadItem = !item.readAt
                  const title = pick(locale, item.title, item.titleAr)
                  const body = pick(locale, item.body, item.bodyAr)
                  const inner = (
                    <>
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{title}</span>
                        {unreadItem && <span className="bg-destructive size-2 shrink-0 rounded-full" aria-label={n.unread.replace("{count}", "1")} />}
                      </span>
                      <span className="text-muted-foreground line-clamp-3 text-xs">{body}</span>
                      <span className="text-muted-foreground/70 text-xs">
                        <DateText date={item.createdAt} time locale={locale} />
                      </span>
                    </>
                  )
                  const cls = `flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 text-start transition-colors ${
                    unreadItem ? "border-primary/40 bg-primary/5" : ""
                  } ${item.link ? "hover:bg-accent" : ""}`
                  const onOpen = () => {
                    if (unreadItem) void markRead(item.id)
                  }
                  return (
                    <li key={item.id}>
                      {item.link ? (
                        <Link href={item.link} className={cls} onClick={onOpen}>
                          {inner}
                        </Link>
                      ) : (
                        <button type="button" onClick={onOpen} className={`${cls} hover:bg-accent`}>
                          {inner}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
