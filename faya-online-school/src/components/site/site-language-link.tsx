"use client"

import { useRouter } from "next/navigation"

import { useLocale } from "@/components/app/locale-provider"
import { LOCALE_COOKIE, type Locale } from "@/lib/i18n/shared"

const LABEL: Record<Locale, string> = { en: "English", ar: "العربية" }

/** Shows the page in the other language, using the same cookie as the app. */
export function SiteLanguageLink() {
  const { locale } = useLocale()
  const router = useRouter()
  const other: Locale = locale === "ar" ? "en" : "ar"

  function switchLanguage() {
    document.cookie = `${LOCALE_COOKIE}=${other}; path=/; max-age=31536000; samesite=lax`
    router.refresh()
  }

  return (
    <button type="button" className="lang" lang={other} onClick={switchLanguage}>
      {LABEL[other]}
    </button>
  )
}
