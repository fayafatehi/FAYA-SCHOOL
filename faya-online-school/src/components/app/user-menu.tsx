"use client"

import { useRouter } from "next/navigation"
import { LogOut, UserCircle2 } from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useT, useLocale } from "@/components/app/locale-provider"

export interface SessionUser {
  name: string
  nameAr?: string
  email: string
  roles: string[]
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")
}

export function UserMenu({ user }: { user: SessionUser }) {
  const t = useT()
  const { locale } = useLocale()
  const router = useRouter()
  const displayName = user.nameAr && locale === "ar" ? user.nameAr : user.name

  async function logout() {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" })
    } catch {
      // cookie may already be gone; proceed to redirect
    }
    router.push("/login")
    router.refresh()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-2" aria-label={displayName}>
          <Avatar className="size-7">
            <AvatarFallback className="bg-primary text-primary-foreground text-[11px] font-semibold">
              {initials(displayName)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-32 truncate text-sm md:inline">{displayName}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex items-center gap-2">
          <UserCircle2 className="size-4 text-muted-foreground" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{displayName}</div>
            <div className="truncate text-xs font-normal text-muted-foreground">{user.email}</div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive">
          <LogOut className="size-4" /> {t.common.logout}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
