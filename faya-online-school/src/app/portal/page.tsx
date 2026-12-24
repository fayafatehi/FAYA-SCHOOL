import Link from "next/link"
import { redirect } from "next/navigation"
import { School, ArrowLeft, Video, CreditCard, Fingerprint } from "lucide-react"

import { getSession } from "@/lib/auth/session"
import { getDictionary, getLocale } from "@/lib/i18n"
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
  "ACADEMIC_MANAGER",
  "ACCOUNTANT",
  "ADMISSION_OFFICER",
  "HR_MANAGER",
  "LIBRARIAN",
  "IT_SUPPORT",
]

/**
 * Phase 5: one portal page, three role dashboards.
 * Admin-family users are sent to /admin; everyone else gets the dashboard
 * matching their highest portal role (TEACHER > STUDENT > PARENT).
 */
export default async function PortalPage() {
  const session = await getSession()
  if (!session) redirect("/login?next=/portal")

  const t = getDictionary(await getLocale())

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
}) {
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
        {showAdminLink && (
          <Link href="/admin" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
            <ArrowLeft className="size-3.5 rtl:rotate-180" /> {adminLinkLabel}
          </Link>
        )}
        <Link href="/portal/live" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
          <Video className="size-3.5" /> {dict.liveSessions.title}
        </Link>
        {showPayLink && (
          <Link href="/portal/pay" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
            <CreditCard className="size-3.5" /> {dict.onlinePay.title}
          </Link>
        )}
        <Link href="/portal/security" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
          <Fingerprint className="size-3.5" /> {dict.passkey.title}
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
