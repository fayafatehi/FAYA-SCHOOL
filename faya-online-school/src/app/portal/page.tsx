import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowLeft, Video, CreditCard, Fingerprint } from "lucide-react"

import { getFreshSession } from "@/lib/auth/fresh-session"
import { getDictionary, getLocale, type Locale } from "@/lib/i18n"
import { BrandLogo } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { UserMenu } from "@/components/app/user-menu"
import { PushSubscribeButton } from "@/components/app/push-subscribe-button"
import { type Dictionary } from "@/components/app/locale-provider"
import { TeacherPortal } from "@/components/app/portal/teacher-portal"
import { StudentPortal } from "@/components/app/portal/student-portal"
import { ParentPortal } from "@/components/app/portal/parent-portal"

// Roles that belong to the admin dashboard, not the portal.
const ADMIN_FAMILY = [
  "SUPER_ADMIN",
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ACADEMIC_MANAGER",
  "ACCOUNTANT",
  "ADMISSION_OFFICER",
  "HR_MANAGER",
  "HEALTH_OFFICER",
  "WELFARE_OFFICER",
  "LIBRARIAN",
  "IT_SUPPORT",
]

/**
 * Phase 5: one portal page, three role dashboards.
 * Admin-family users are sent to /admin; everyone else gets the dashboard
 * matching their highest portal role (TEACHER > STUDENT > PARENT).
 */
export default async function PortalPage() {
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/portal")
  // U1: a role that must set up two-step sign-in lands on the set-up page.
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")

  const locale = await getLocale()
  const t = getDictionary(locale)

  const isTeacher = session.roles.includes("TEACHER")
  const isStudent = session.roles.includes("STUDENT")
  const isParent = session.roles.includes("PARENT")
  if (!isTeacher && !isStudent && !isParent) redirect("/admin")

  const isAdminFamily = session.roles.some((r) => ADMIN_FAMILY.includes(r))
  if (isAdminFamily) redirect("/admin")

  return (
    <PortalShell
      sessionName={session.name}
      sessionNameAr={session.nameAr}
      sessionEmail={session.email}
      sessionRoles={session.roles}
      adminLinkLabel={t.portal.adminLink}
      showAdminLink={isTeacher}
      showPayLink={isStudent || isParent}
      dict={t}
      locale={locale}
    >
      {isTeacher ? <TeacherPortal /> : isStudent ? <StudentPortal /> : <ParentPortal />}
    </PortalShell>
  )
}

function PortalShell({
  children,
  sessionName,
  sessionNameAr,
  sessionEmail,
  sessionRoles,
  adminLinkLabel,
  showAdminLink,
  showPayLink = false,
  dict,
  locale,
}: {
  children: React.ReactNode
  sessionName: string
  sessionNameAr?: string
  sessionEmail: string
  sessionRoles: string[]
  adminLinkLabel: string
  showAdminLink: boolean
  showPayLink?: boolean
  dict: Dictionary
  locale: Locale
}) {
  return (
    <div className="min-h-screen">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <Link href="/portal" className="flex items-center gap-2">
          <BrandLogo variant={locale} on="teal" />
        </Link>
        <div className="flex-1" />
        {showAdminLink && (
          <Link href="/admin" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
            <ArrowLeft className="size-4 rtl:rotate-180" /> <span className="max-sm:sr-only">{adminLinkLabel}</span>
          </Link>
        )}
        <Link href="/portal/live" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
          <Video className="size-4" /> <span className="max-sm:sr-only">{dict.liveSessions.title}</span>
        </Link>
        {showPayLink && (
          <Link href="/portal/pay" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
            <CreditCard className="size-4" /> <span className="max-sm:sr-only">{dict.onlinePay.title}</span>
          </Link>
        )}
        <Link href="/portal/security" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
          <Fingerprint className="size-4" /> <span className="max-sm:sr-only">{dict.passkey.title}</span>
        </Link>
        <PushSubscribeButton />
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
        <div className="[&_button]:text-white [&_button:hover]:bg-white/10">
          <ThemeSwitcher />
        </div>
        <UserMenu user={{ name: sessionName, nameAr: sessionNameAr, email: sessionEmail, roles: sessionRoles }} />
      </header>
      <main className="mx-auto max-w-5xl p-4 md:p-6">{children}</main>
    </div>
  )
}
