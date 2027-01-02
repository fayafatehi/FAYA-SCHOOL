"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { BriefcaseBusiness, CalendarClock, ClipboardCheck, ClipboardList, CreditCard, GraduationCap, HeartHandshake, PlugZap, ScrollText, UserCog, UserPlus, UsersRound, Webhook, type LucideIcon } from "lucide-react"

import { fayaIcon } from "@/components/brand/icons"
import { useT } from "@/components/app/locale-provider"
import { hasAnyPermission, hasPermission } from "@/lib/rbac"
import { FileInput } from "lucide-react"
import { cn } from "@/lib/utils"

/** FAYA icons where the set has one; lucide fills the rest in the same stroke. */
const NAV_ICONS = {
  home: fayaIcon("home"),
  students: fayaIcon("students"),
  courses: fayaIcon("courses"),
  calendar: fayaIcon("calendar"),
  attendance: fayaIcon("attendance"),
  homework: fayaIcon("homework"),
  fees: fayaIcon("fees"),
  library: fayaIcon("library"),
  transport: fayaIcon("transport"),
  live: fayaIcon("live-class"),
  messages: fayaIcon("messages"),
  alerts: fayaIcon("alerts"),
  security: fayaIcon("security"),
  settings: fayaIcon("settings"),
  reports: fayaIcon("grades"),
  language: fayaIcon("language"),
}

interface NavItem {
  href: string
  labelKey: "importData" | "dashboard" | "students" | "admissions" | "staff" | "academics" | "timetable" | "attendance" | "achievements" | "lms" | "finance" | "library" | "transport" | "concerns" | "consentsList" | "messagesReview" | "hr" | "notify" | "integrations" | "webhooks" | "sessions" | "onlinePay" | "announcements" | "calendar" | "reports" | "users" | "lessonPlans"
    | "invitations" | "roles" | "settings" | "audit" | "portal" | "publicSite"
  icon: LucideIcon | ReturnType<typeof fayaIcon>
  /** One permission, or several of which ANY one is enough (R5: same rule as the page gate). */
  permission?: string | string[]
}

interface NavGroup {
  labelKey: "gMain" | "gPeople" | "gAcademics" | "gOperations" | "gCommunication" | "gAdmin"
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  {
    labelKey: "gMain",
    items: [{ href: "/admin", labelKey: "dashboard", icon: NAV_ICONS.home, permission: "dashboard:read" }],
  },
  {
    labelKey: "gPeople",
    items: [
      { href: "/admin/students", labelKey: "students", icon: NAV_ICONS.students, permission: "students:read" },
      { href: "/admin/consents", labelKey: "consentsList", icon: ClipboardCheck, permission: "students:read" },
      { href: "/admin/admissions", labelKey: "admissions", icon: ClipboardList, permission: "admissions:read" },
      { href: "/admin/staff", labelKey: "staff", icon: BriefcaseBusiness, permission: "staff:read" },
      // T3: shows for anybody who can run at least one import kind.
      { href: "/admin/import", labelKey: "importData", icon: FileInput, permission: ["classes:manage", "finance:manage", "staff:create", "students:create", "guardians:manage"] },
    ],
  },
  {
    labelKey: "gAcademics",
    items: [
      { href: "/admin/academics", labelKey: "academics", icon: NAV_ICONS.courses, permission: "academic:read" },
      { href: "/admin/timetable", labelKey: "timetable", icon: CalendarClock, permission: "timetable:read" },
      { href: "/admin/attendance", labelKey: "attendance", icon: NAV_ICONS.attendance, permission: "attendance:read" },
      { href: "/admin/achievements", labelKey: "achievements", icon: NAV_ICONS.homework, permission: "academic:read" },
      { href: "/admin/lesson-plans", labelKey: "lessonPlans", icon: NAV_ICONS.courses, permission: "academic:read" },
      { href: "/admin/lms", labelKey: "lms", icon: NAV_ICONS.homework, permission: ["lms:read", "exams:manage", "grades:manage"] },
    ],
  },
  {
    labelKey: "gOperations",
    items: [
      { href: "/admin/finance", labelKey: "finance", icon: NAV_ICONS.fees, permission: "finance:read" },
      { href: "/admin/online-payments", labelKey: "onlinePay", icon: CreditCard, permission: "finance:read" },
      { href: "/admin/library", labelKey: "library", icon: NAV_ICONS.library, permission: "library:read" },
      { href: "/admin/transport", labelKey: "transport", icon: NAV_ICONS.transport, permission: "transport:read" },
      { href: "/admin/concerns", labelKey: "concerns", icon: HeartHandshake, permission: "concerns:manage" },
      { href: "/admin/messages", labelKey: "messagesReview", icon: ScrollText, permission: "messages:review" },
      { href: "/admin/hr", labelKey: "hr", icon: UsersRound, permission: "hr:read" },
      { href: "/admin/sessions", labelKey: "sessions", icon: NAV_ICONS.live, permission: "live:read" },
      { href: "/admin/integrations", labelKey: "integrations", icon: PlugZap, permission: "notify:read" },
      { href: "/admin/webhooks", labelKey: "webhooks", icon: Webhook, permission: "webhooks:read" },
      { href: "/admin/reports", labelKey: "reports", icon: NAV_ICONS.reports, permission: "reports:read" },
    ],
  },
  {
    labelKey: "gCommunication",
    items: [
      { href: "/admin/announcements", labelKey: "announcements", icon: NAV_ICONS.messages, permission: "announcements:read" },
      { href: "/admin/notify", labelKey: "notify", icon: NAV_ICONS.alerts, permission: "notify:read" },
      { href: "/admin/calendar", labelKey: "calendar", icon: NAV_ICONS.calendar, permission: "calendar:read" },
    ],
  },
  {
    labelKey: "gAdmin",
    items: [
      { href: "/admin/users", labelKey: "users", icon: UserCog, permission: "users:read" },
      { href: "/admin/invitations", labelKey: "invitations", icon: UserPlus, permission: "guardians:manage" },
      { href: "/admin/roles", labelKey: "roles", icon: NAV_ICONS.security, permission: "roles:read" },
      { href: "/admin/settings", labelKey: "settings", icon: NAV_ICONS.settings, permission: "settings:read" },
      { href: "/admin/audit", labelKey: "audit", icon: ScrollText, permission: "audit:read" },
      { href: "/portal", labelKey: "portal", icon: GraduationCap },
      { href: "/", labelKey: "publicSite", icon: NAV_ICONS.language },
    ],
  },
]

function NavLinks({ perms, onNavigate, hidden }: { perms: string[]; onNavigate?: () => void; hidden?: string[] }) {
  const t = useT()
  const pathname = usePathname()

  return (
    <nav className="flex flex-col gap-5 px-3 py-4">
      {NAV.map((group) => {
        const items = group.items.filter((i) => {
          if (!i.permission) return true
          // U4: a hidden area's menu item disappears (for SUPER_ADMIN too).
          if (hidden && hidden.length > 0 && isNavHidden(i.href, hidden)) return false
          return Array.isArray(i.permission) ? hasAnyPermission(perms, i.permission) : hasPermission(perms, i.permission)
        })
        if (items.length === 0) return null
        return (
          <div key={group.labelKey}>
            <div className="text-white/50 mb-1.5 px-3 text-xs font-semibold uppercase tracking-widest">
              {t.nav[group.labelKey]}
            </div>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active =
                  item.href === "/admin" || item.href === "/" ? pathname === item.href : pathname.startsWith(item.href)
                const Icon = item.icon
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={onNavigate}
                      className={cn(
                        "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                        active
                          ? "bg-sidebar-active text-sidebar-primary font-semibold"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      )}
                    >
                      <Icon className="size-5 shrink-0" strokeWidth={1.75} />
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

export /** U4: which nav hrefs a hidden area owns (prefix match, same rule as the
 *  server's areaOfPath — keep in step with src/lib/areas.ts). */
function isNavHidden(href: string, hidden: string[]): boolean {
  const PAIRS: Record<string, string[]> = {
    library: ["/admin/library"],
    bus: ["/admin/transport"],
    payroll: ["/admin/hr/payroll", "/admin/payroll", "/admin/hr/salaries"],
    "ai-helper": ["/admin/ai", "/admin/study"],
    "badges-portfolio": ["/admin/achievements", "/admin/portfolio", "/admin/badges"],
    "lesson-plans": ["/admin/lesson-plans"],
    "live-classes": ["/admin/live", "/admin/live-classes"],
    "online-payments": ["/admin/online-payments"],
    webhooks: ["/admin/webhooks", "/admin/integrations"],
  }
  return hidden.some((h) => (PAIRS[h] ?? []).some((p) => href === p || href.startsWith(`${p}/`)))
}

export function SidebarContent({ perms, hidden }: { perms: string[]; hidden?: string[] }) {
  return <NavLinks perms={perms} hidden={hidden} />
}

export function MobileSidebar({ perms, hidden }: { perms: string[]; hidden?: string[] }) {
  return <NavLinks perms={perms} hidden={hidden} />
}
