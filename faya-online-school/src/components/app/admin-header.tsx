"use client"

import { useState } from "react"
import Link from "next/link"
import { Menu, Fingerprint } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { BrandMark } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { UserMenu, type SessionUser } from "@/components/app/user-menu"
import { NotificationsBell } from "@/components/app/notifications-bell"
import { MobileSidebar } from "@/components/app/nav"
import { useLocale, useT } from "@/components/app/locale-provider"

interface AdminHeaderProps {
  user: SessionUser
  perms: string[]
  hidden?: string[]
  schoolName: string
  schoolNameAr: string
  notifications: React.ComponentProps<typeof NotificationsBell>["initial"]
}

export function AdminHeader({ user, perms, hidden, schoolName, schoolNameAr, notifications }: AdminHeaderProps) {
  const [open, setOpen] = useState(false)
  const { locale } = useLocale()
  const t = useT()

  return (
    <header className="bg-background/90 sticky top-0 z-40 flex h-14 shrink-0 items-center gap-3 border-b px-4 backdrop-blur">
      {/* Mobile sidebar */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="Menu">
            <Menu className="size-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side={locale === "ar" ? "right" : "left"} className="bg-sidebar p-0 w-72">
          <SheetHeader className="border-sidebar-border border-b pb-4">
            <SheetTitle className="flex items-center gap-2 text-white">
              <BrandMark className="size-7" />
              {locale === "ar" ? schoolNameAr : schoolName}
            </SheetTitle>
          </SheetHeader>
          <MobileSidebar perms={perms} hidden={hidden} />
        </SheetContent>
      </Sheet>

      <Link href="/admin" className="hidden items-center gap-2 md:flex">
        <span className="font-display text-base font-semibold tracking-tight">
          {locale === "ar" ? schoolNameAr : schoolName}
        </span>
      </Link>

      <div className="flex-1" />

      <LanguageSwitcher />
      <ThemeSwitcher />
      <Link
        href="/portal/security"
        className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-xs"
        aria-label={t.passkey.title}
        data-testid="admin-passkey-link"
      >
        <Fingerprint className="size-3.5" />
        <span className="hidden sm:inline">{t.passkey.title}</span>
      </Link>
      <NotificationsBell initial={notifications} />
      <UserMenu user={user} />
    </header>
  )
}
