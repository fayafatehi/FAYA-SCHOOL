import Link from "next/link"
import { redirect } from "next/navigation"
import { School, ArrowLeft } from "lucide-react"

import { getSession } from "@/lib/auth/session"
import { getDictionary, getLocale } from "@/lib/i18n"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { PasskeyManager } from "@/components/app/portal/passkey-manager"

/**
 * FUT-03 batch 1: passkey management for any signed-in user (portal roles and
 * admin family alike — biometric sign-in is for everyone). Standalone page so
 * admin users can reach it too; linked from the portal header.
 */
export default async function PortalSecurityPage() {
  const session = await getSession()
  if (!session) redirect("/login?next=/portal/security")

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
      <main className="mx-auto max-w-3xl p-4 md:p-6">
        <h1 className="font-display mb-4 text-xl font-bold tracking-tight">{t.passkey.title}</h1>
        <PasskeyManager />
      </main>
    </div>
  )
}
