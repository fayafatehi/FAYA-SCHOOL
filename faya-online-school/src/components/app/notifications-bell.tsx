"use client"

import { useEffect, useState } from "react"
import { Bell } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useLocale, useT } from "@/components/app/locale-provider"
import { formatDateTime } from "@/lib/utils"

interface NotificationItem {
  id: string
  title: string
  titleAr?: string | null
  body: string
  bodyAr?: string | null
  type: string
  link?: string | null
  readAt?: string | null
  createdAt: string
}

export function NotificationsBell({ initial }: { initial: NotificationItem[] }) {
  const [items, setItems] = useState<NotificationItem[]>(initial)
  const [open, setOpen] = useState(false)
  const { locale } = useLocale()
  const t = useT()

  const unread = items.filter((n) => !n.readAt).length

  async function markAllRead() {
    const ids = items.filter((n) => !n.readAt).map((n) => n.id)
    if (ids.length === 0) return
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })))
    try {
      await fetch("/api/v1/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      })
    } catch {
      // optimistic update stays; will re-sync on next load
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="size-4" />
          {unread > 0 && (
            <span className="bg-destructive absolute end-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-3 py-2 text-sm font-semibold">{t.dashboard.latestAnnouncements}</div>
        <div className="max-h-72 overflow-y-auto">
          {items.length === 0 ? (
            <div className="text-muted-foreground px-3 py-6 text-center text-sm">{t.dashboard.noAnnouncements}</div>
          ) : (
            items.map((n) => (
              <div key={n.id} className="border-b px-3 py-2.5 last:border-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-medium">
                    {locale === "ar" && n.titleAr ? n.titleAr : n.title}
                    {!n.readAt && <span className="bg-destructive ms-2 inline-block size-1.5 rounded-full align-middle" />}
                  </div>
                </div>
                <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">
                  {locale === "ar" && n.bodyAr ? n.bodyAr : n.body}
                </p>
                <div className="text-muted-foreground/70 mt-1 text-xs">{formatDateTime(n.createdAt, locale)}</div>
              </div>
            ))
          )}
        </div>
        {unread > 0 && (
          <button
            onClick={markAllRead}
            className="text-primary hover:bg-accent w-full border-t px-3 py-2 text-center text-xs font-medium"
          >
            {locale === "ar" ? "تحديد الكل كمقروء" : "Mark all as read"}
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
