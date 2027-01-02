import Link from "next/link"
import { redirect } from "next/navigation"
import { LogIn, GraduationCap, ShieldAlert } from "lucide-react"

import { getFreshSession } from "@/lib/auth/fresh-session"
import { db } from "@/lib/prisma"
import { getLocale, getDictionary } from "@/lib/i18n"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { CheckinClient } from "@/components/app/checkin-client"
import { BrandMark } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"


export default async function CheckinPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams
  const session = await getFreshSession()
  // U1: a person whose role must set up two-step sign-in lands on the set-up.
  if (session?.mfaSetupRequired) redirect("/portal/security?setup=1")
  const locale = await getLocale()
  const dict = getDictionary(locale)
  const c = dict.checkin
  const school = await db.school.findFirst()

  // Not signed in: remember the scanned code across the login redirect.
  if (!session) {
    const next = token ? `/check-in?token=${encodeURIComponent(token)}` : "/check-in"
    return (
      <CenterShell locale={locale} schoolName={school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"}>
        <Card className="mx-auto w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <span className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-full">
              <LogIn className="size-5" />
            </span>
            <h1 className="font-display text-lg font-bold">{c.title}</h1>
            <p className="text-muted-foreground text-sm">{c.subtitle}</p>
            <Button asChild className="mt-2">
              <Link href={`/login?next=${encodeURIComponent(next)}`}>{dict.common.login}</Link>
            </Button>
          </CardContent>
        </Card>
      </CenterShell>
    )
  }

  // Only students can self check-in (mirrors the API rule).
  if (!session.roles.includes("STUDENT")) {
    return (
      <CenterShell locale={locale} schoolName={school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"}>
        <Card className="mx-auto w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <ShieldAlert className="size-5" />
            </span>
            <h1 className="font-display text-lg font-bold">{c.title}</h1>
            <p className="text-muted-foreground text-sm">{c.subtitle}</p>
          </CardContent>
        </Card>
      </CenterShell>
    )
  }

  if (!token) {
    return (
      <CenterShell locale={locale} schoolName={school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"}>
        <Card className="mx-auto w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <span className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-full">
              <GraduationCap className="size-5" />
            </span>
            <h1 className="font-display text-lg font-bold">{c.title}</h1>
            <p className="text-muted-foreground text-sm">{c.subtitle}</p>
            <Button asChild variant="outline" className="mt-2">
              <Link href="/portal">{c.goPortal}</Link>
            </Button>
          </CardContent>
        </Card>
      </CenterShell>
    )
  }

  return (
    <CenterShell locale={locale} schoolName={school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"}>
      <CheckinClient token={token} />
    </CenterShell>
  )
}

function CenterShell({
  children,
  locale,
  schoolName,
}: {
  children: React.ReactNode
  locale: string
  schoolName: string
}) {
  return (
    <div className="bg-background flex min-h-screen flex-col">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <span className="flex items-center gap-2">
          <BrandMark />
          <span className="text-sm font-bold text-white">{schoolName}</span>
        </span>
        <div className="flex-1" />
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center p-4">{children}</main>
    </div>
  )
}
