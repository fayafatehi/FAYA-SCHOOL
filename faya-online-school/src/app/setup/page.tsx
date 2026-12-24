import { redirect } from "next/navigation"
import { connection } from "next/server"

import { BrandLogo } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"
import { Card, CardContent } from "@/components/ui/card"
import { getDictionary, getLocale } from "@/lib/i18n"
import { db } from "@/lib/prisma"
import { setupState } from "@/lib/setup"
import { SetupForm } from "./setup-form"

export default async function SetupPage() {
  await connection()
  const state = await setupState(db)
  if (state === "DONE") redirect("/login")
  const s = getDictionary(await getLocale()).setup

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <div className="flex justify-end gap-1 p-4">
        <LanguageSwitcher />
        <ThemeSwitcher />
      </div>
      <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-16">
        <div className="mb-8 text-center">
          <BrandLogo variant="bilingual" className="mx-auto mb-6 h-12" />
          <h1 className="font-display text-2xl font-bold tracking-tight">{s.title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{s.subtitle}</p>
        </div>
        {state === "NO_KEY" ? (
          <Card>
            <CardContent className="space-y-2 text-sm">
              <p className="font-semibold">{s.noKeyTitle}</p>
              <p className="text-muted-foreground">{s.noKeyBody}</p>
            </CardContent>
          </Card>
        ) : (
          <SetupForm />
        )}
      </main>
    </div>
  )
}
