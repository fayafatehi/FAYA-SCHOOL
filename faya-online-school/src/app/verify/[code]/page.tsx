// Public QR document verification page (P8-08). No session required: anyone
// scanning a receipt / report-card QR lands here and sees an authentic /
// not-valid verdict for the scanned code.
import { School } from "lucide-react"

import { db } from "@/lib/prisma"
import { getLocale, getDictionary } from "@/lib/i18n"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { VerifyClient } from "@/components/app/verify-client"

export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const locale = await getLocale()
  const dict = getDictionary(locale)
  const school = await db.school.findFirst()
  const schoolName = school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <header className="bg-primary flex h-14 items-center gap-3 px-4">
        <span className="flex items-center gap-2">
          <span className="bg-sidebar-primary text-sidebar-primary-foreground flex size-8 items-center justify-center rounded-lg">
            <School className="size-4" />
          </span>
          <span className="text-sm font-bold text-white">{schoolName}</span>
        </span>
        <div className="flex-1" />
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center p-4">
        <VerifyClient code={code} schoolName={schoolName} />
      </main>
    </div>
  )
}
