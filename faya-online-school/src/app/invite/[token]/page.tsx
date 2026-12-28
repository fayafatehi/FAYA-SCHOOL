import type { Metadata } from "next"

import { BrandLogo } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { Card, CardContent } from "@/components/ui/card"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getDictionary, getLocale } from "@/lib/i18n"
import { openInvitation } from "@/lib/invitations"
import { db } from "@/lib/prisma"
import { InviteForm } from "./invite-form"

// The address holds the link itself, so it goes to no other site and no search engine.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } }

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const locale = await getLocale()
  const t = getDictionary(locale).invitations
  const [invitation, session, school] = await Promise.all([openInvitation(token), getFreshSession(), db.school.findFirst()])
  const me = session ? await db.user.findUnique({ where: { id: session.sub }, select: { id: true, email: true, isActive: true } }) : null
  const mayUseMine = me?.isActive && invitation && invitation.kind !== "STUDENT" && me.id !== invitation.createdById

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <div className="flex justify-end gap-1 p-4">
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>
      <main className="mx-auto w-full max-w-sm flex-1 px-4 pb-16">
        <div className="mb-8 text-center">
          <BrandLogo variant="bilingual" className="mx-auto mb-6 h-12" />
          <h1 className="font-display text-2xl font-bold tracking-tight">{school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"}</h1>
        </div>
        {invitation ? (
          <InviteForm
            token={token}
            kind={invitation.kind}
            name={(locale === "ar" && invitation.fullNameAr) || invitation.fullName}
            email={invitation.email ?? ""}
            myEmail={mayUseMine ? me.email : null}
          />
        ) : (
          <Card>
            <CardContent className="space-y-2 text-center text-sm" data-testid="invite-invalid">
              <p className="font-semibold">{t.invalidTitle}</p>
              <p className="text-muted-foreground">{t.invalidBody}</p>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  )
}
