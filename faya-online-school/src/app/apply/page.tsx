import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { db } from "@/lib/prisma"
import { getLocale, getDictionary } from "@/lib/i18n"
import { APPLICATIONS_OPEN, NOT_OPEN } from "@/lib/site/content"
import { ApplyForm } from "@/components/app/apply-form"
import { BrandMark } from "@/components/brand/logo"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { ThemeSwitcher } from "@/components/app/theme-switcher"


export default async function ApplyPage() {
  const locale = await getLocale()
  const dict = getDictionary(locale)
  const school = await db.school.findFirst()

  const gradeLevels = await db.gradeLevel.findMany({
    orderBy: { level: "asc" },
    select: { id: true, name: true, nameAr: true },
  })

  return (
    <div className="bg-background min-h-screen">
      <header className="bg-sidebar flex h-14 items-center gap-3 px-4">
        <Link href="/" className="flex items-center gap-2">
          <BrandMark />
          <span className="text-sm font-bold text-white">
            {school ? (locale === "ar" ? school.nameAr : school.name) : "FAYA"}
          </span>
        </Link>
        <div className="flex-1" />
        <div className="[&_button]:text-sidebar-foreground [&_button:hover]:bg-white/10">
          <LanguageSwitcher />
        </div>
        <div className="[&_button]:text-white [&_button:hover]:bg-white/10">
          <ThemeSwitcher />
        </div>
        <Link
          href="/"
          className="text-sidebar-foreground hover:text-sidebar-accent-foreground flex items-center gap-1.5 text-xs"
        >
          <ArrowLeft className="size-3.5 rtl:rotate-180" /> {dict.common.back}
        </Link>
      </header>
      <main className="mx-auto max-w-6xl p-4 md:p-6">
        {!APPLICATIONS_OPEN && (
          <p className="bg-warning-soft text-warning-text mb-4 rounded-md px-4 py-3 text-sm" role="note">
            <strong>{NOT_OPEN.title[locale]}</strong> {NOT_OPEN.form[locale]}
          </p>
        )}
        <ApplyForm gradeLevels={gradeLevels} />
      </main>
    </div>
  )
}
