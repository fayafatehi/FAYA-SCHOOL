import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { getFreshSession } from "@/lib/auth/fresh-session"
import { db } from "@/lib/prisma"
import { getDictionary, getLocale } from "@/lib/i18n"
import { BrandLogo } from "@/components/brand/logo"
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
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/portal/live")
  // U4: the school may hide this area — the page says so.
  if ((await import("@/lib/areas")).isAreaOff("/portal/live", "page", await (await import("@/lib/areas")).hiddenAreas(db))) redirect("/area-off")
  // U1: a role that must set up two-step sign-in lands on the set-up page.
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")

  const isTeacher = session.roles.includes("TEACHER")
  const isStudent = session.roles.includes("STUDENT")
  const isParent = session.roles.includes("PARENT")
  if (!isTeacher && !isStudent && !isParent) redirect("/admin")

  const isAdminFamily = session.roles.some((r) => ADMIN_FAMILY.includes(r))
  if (isAdminFamily) redirect("/admin")

  const locale = await getLocale()
  const t = getDictionary(locale)

  return (
    <div className="min-h-screen">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <Link href="/portal" className="flex items-center gap-2">
          <BrandLogo variant={locale} on="teal" />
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
