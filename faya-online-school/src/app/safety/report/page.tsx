import { redirect } from "next/navigation"

import { getFreshSession } from "@/lib/auth/fresh-session"
import { BrandLogo } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { ConcernForm } from "@/components/app/concern-form"

/**
 * K1: the concern report form — every signed-in person, one tap from the
 * portal start pages and from /safety. Signed-in only: an unsigned visitor
 * goes to sign-in and comes back. The page itself reads nothing sensitive —
 * the answers come from GET /api/v1/concerns/options under the caller's own
 * rules.
 */
export default async function ConcernReportPage() {
  const session = await getFreshSession()
  if (!session) redirect("/login?next=/safety/report")
  // U1: the set-up page for a role that must have two-step sign-in.
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3">
          <BrandLogo variant="bilingual" />
          <div className="flex items-center gap-1.5">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
        </div>
      </header>
      <main className="container mx-auto max-w-3xl px-4 py-6">
        <ConcernForm />
      </main>
    </div>
  )
}
