import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { getFreshSession } from "@/lib/auth/fresh-session"
import { db } from "@/lib/prisma"
import { getDictionary, getLocale } from "@/lib/i18n"
import { BrandLogo } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { PasskeyManager } from "@/components/app/portal/passkey-manager"
import { SecurityClient } from "@/components/app/portal/security-client"

/**
 * U1: the one page for the account's own safety — the own password, two-step
 * sign-in (QR and key, the first code switches it on, ten one-time recovery
 * codes), switching it off, and "sign out everywhere". Everybody who is
 * signed in can open it. When the school requires two-step sign-in for one of
 * the person's roles, this page IS the set-up page (?setup=1).
 */
export default async function PortalSecurityPage() {
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/portal/security")

  const locale = await getLocale()
  const t = getDictionary(locale)

  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: {
      mfaEnabled: true,
      mfaPendingSecret: true,
      recoveryCodes: { where: { usedAt: null }, select: { id: true } },
    },
  })

  const required = await import("@/lib/auth/mfa-gate").then((m) => m.mfaRequiredRoles(db))

  return (
    <div className="min-h-screen">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <Link href="/portal" className="flex items-center gap-2">
          <BrandLogo variant={locale} on="teal" />
        </Link>
        <div className="flex-1" />
        <Link href="/portal" className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs">
          <ArrowLeft className="size-3.5 rtl:rotate-180" /> {t.portal.title}
        </Link>
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
        <div className="[&_button]:text-white [&_button:hover]:bg-white/10">
          <ThemeSwitcher />
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-6 p-4 md:p-6">
        <SecurityClient
          mfaEnabled={user?.mfaEnabled ?? false}
          setupPending={!!user?.mfaPendingSecret}
          recoveryLeft={user?.recoveryCodes.length ?? 0}
          mfaRequiredForMe={session.mfaSetupRequired === true}
          requiredRoles={required}
        />
        <PasskeyManager />
      </main>
    </div>
  )
}
