"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BellRing,
  Bus,
  Library,
  PlugZap,
  UsersRound,
  Video,
  Webhook,
  LayoutDashboard,
  Users,
  BriefcaseBusiness,
  BookOpenText,
  ClipboardCheck,
  CreditCard,
  ClipboardList,
  CalendarClock,
  Wallet,
  Megaphone,
  CalendarDays,
  FileBarChart2,
  UserCog,
  ShieldCheck,
  Settings,
  ScrollText,
  GraduationCap,
  Globe,
  type LucideIcon,
} from "lucide-react"

import { useT } from "@/components/app/locale-provider"
import { hasPermission } from "@/lib/rbac"
import { cn } from "@/lib/utils"

interface NavItem {
  href: string
  labelKey: "dashboard" | "students" | "admissions" | "staff" | "academics" | "timetable" | "attendance" | "lms" | "finance" | "library" | "transport" | "hr" | "notify" | "integrations" | "webhooks" | "sessions" | "onlinePay" | "announcements" | "calendar" | "reports" | "users" | "roles" | "settings" | "audit" | "portal" | "publicSite"
  icon: LucideIcon
  permission?: string
}

interface NavGroup {
  labelKey: "gMain" | "gPeople" | "gAcademics" | "gOperations" | "gCommunication" | "gAdmin"
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  {
    labelKey: "gMain",
    items: [{ href: "/admin", labelKey: "dashboard", icon: LayoutDashboard, permission: "dashboard:read" }],
  },
  {
    labelKey: "gPeople",
    items: [
      { href: "/admin/students", labelKey: "students", icon: Users, permission: "students:read" },
      { href: "/admin/admissions", labelKey: "admissions", icon: ClipboardList, permission: "admissions:read" },
      { href: "/admin/staff", labelKey: "staff", icon: BriefcaseBusiness, permission: "staff:read" },
    ],
  },
  {
    labelKey: "gAcademics",
    items: [
      { href: "/admin/academics", labelKey: "academics", icon: BookOpenText, permission: "academic:read" },
      { href: "/admin/timetable", labelKey: "timetable", icon: CalendarClock, permission: "timetable:read" },
      { href: "/admin/attendance", labelKey: "attendance", icon: ClipboardCheck, permission: "attendance:read" },
      { href: "/admin/lms", labelKey: "lms", icon: GraduationCap, permission: "lms:read" },
    ],
  },
  {
    labelKey: "gOperations",
    items: [
      { href: "/admin/finance", labelKey: "finance", icon: Wallet, permission: "finance:read" },
      { href: "/admin/online-payments", labelKey: "onlinePay", icon: CreditCard, permission: "finance:read" },
      { href: "/admin/library", labelKey: "library", icon: Library, permission: "library:read" },
      { href: "/admin/transport", labelKey: "transport", icon: Bus, permission: "transport:read" },
      { href: "/admin/hr", labelKey: "hr", icon: UsersRound, permission: "hr:read" },
      { href: "/admin/sessions", labelKey: "sessions", icon: Video, permission: "live:read" },
      { href: "/admin/integrations", labelKey: "integrations", icon: PlugZap, permission: "notify:read" },
      { href: "/admin/webhooks", labelKey: "webhooks", icon: Webhook, permission: "webhooks:read" },
      { href: "/admin/reports", labelKey: "reports", icon: FileBarChart2, permission: "reports:read" },
    ],
  },
  {
    labelKey: "gCommunication",
    items: [
      { href: "/admin/announcements", labelKey: "announcements", icon: Megaphone, permission: "announcements:read" },
      { href: "/admin/notify", labelKey: "notify", icon: BellRing, permission: "notify:read" },
      { href: "/admin/calendar", labelKey: "calendar", icon: CalendarDays, permission: "calendar:read" },
    ],
  },
  {
    labelKey: "gAdmin",
    items: [
      { href: "/admin/users", labelKey: "users", icon: UserCog, permission: "users:read" },
      { href: "/admin/roles", labelKey: "roles", icon: ShieldCheck, permission: "roles:read" },
      { href: "/admin/settings", labelKey: "settings", icon: Settings, permission: "settings:read" },
      { href: "/admin/audit", labelKey: "audit", icon: ScrollText, permission: "audit:read" },
      { href: "/portal", labelKey: "portal", icon: GraduationCap },
      { href: "/", labelKey: "publicSite", icon: Globe },
    ],
  },
]

function NavLinks({ perms, onNavigate }: { perms: string[]; onNavigate?: () => void }) {
  const t = useT()
  const pathname = usePathname()

  return (
    <nav className="flex flex-col gap-5 px-3 py-4">
      {NAV.map((group) => {
        const items = group.items.filter((i) => !i.permission || hasPermission(perms, i.permission))
        if (items.length === 0) return null
        return (
          <div key={group.labelKey}>
            <div className="text-white/50 mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-widest">
              {t.nav[group.labelKey]}
            </div>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active =
                  item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href)
                const Icon = item.icon
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      className={cn(
                        "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                        active
                          ? "bg-white/12 font-semibold text-white"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      )}
                    >
                      <Icon className={cn("size-4 shrink-0", active && "text-sidebar-primary")} />
                      <span className="truncate">{t.nav[item.labelKey]}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

export function SidebarContent({ perms }: { perms: string[] }) {
  return <NavLinks perms={perms} />
}

export function MobileSidebar({ perms }: { perms: string[] }) {
  return <NavLinks perms={perms} />
}
