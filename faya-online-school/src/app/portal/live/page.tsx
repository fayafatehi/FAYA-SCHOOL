import Link from "next/link"
import { redirect } from "next/navigation"
import { School, ArrowLeft } from "lucide-react"

import { getSession } from "@/lib/auth/session"
import { getDictionary, getLocale } from "@/lib/i18n"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { UserMenu } from "@/components/app/user-menu"
import { PortalLiveClient } from "@/components/app/portal-live-client"

// Roles that belong to the admin dashboard, not the portal (same set as /portal).
const ADMIN_FAMILY = [
  "SUPER_ADMIN",
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "ACADEMIC_MANAGER",
  "ACCOUNTANT",
  "ADMISSION_OFFICER",
  "HR_MANAGER",
  "LIBRARIAN",
  "IT_SUPPORT",
]

/**
 * Phase 8 (P8-05): portal live sessions view. Same viewer rules as /portal:
 * unauthenticated → login, admin-family → /admin, everyone else
 * (TEACHER / STUDENT / PARENT) sees their scoped sessions.
 */
export default async function PortalLivePage() {
  const session = await getSession()
  if (!session) redirect("/login?next=/portal/live")

  const isTeacher = session.roles.includes("TEACHER")
  const isStudent = session.roles.includes("STUDENT")
  const isParent = session.roles.includes("PARENT")
  if (!isTeacher && !isStudent && !isParent) redirect("/admin")

  const isAdminFamily = session.roles.some((r) => ADMIN_FAMILY.includes(r))
  if (isAdminFamily) redirect("/admin")

  const t = getDictionary(await getLocale())

  return (
    <div className="min-h-screen">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <Link href="/portal" className="flex items-center gap-2">
          <span className="bg-sidebar-primary text-sidebar-primary-foreground flex size-8 items-center justify-center rounded-lg">
            <School className="size-4" />
          </span>
          <span className="text-sm font-bold text-white">FAYA</span>
        </Link>
        <div className="flex-1" />
        {isTeacher && (
          <Link href="/portal" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
            <ArrowLeft className="size-3.5 rtl:rotate-180" /> {t.portal.adminLink}
          </Link>
        )}
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
        <div className="[&_button]:text-white [&_button:hover]:bg-white/10">
          <ThemeSwitcher />
        </div>
        <UserMenu user={{ name: session.name, nameAr: session.nameAr, email: session.email, roles: session.roles }} />
      </header>
      <main className="mx-auto max-w-5xl p-4 md:p-6">
        <PortalLiveClient />
      </main>
    </div>
  )
}
