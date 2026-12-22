import { cookies } from "next/headers"
import en from "./dictionaries/en"
import ar from "./dictionaries/ar"
import { LOCALES, LOCALE_COOKIE, DEFAULT_LOCALE, dir, isLocale, type Locale } from "./shared"

export { LOCALES, LOCALE_COOKIE, DEFAULT_LOCALE, dir, isLocale }
export type { Locale }

export type Dictionary = typeof en

const dictionaries: Record<Locale, Dictionary> = { en, ar }

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale]
}

/** Server-side locale resolution: cookie -> default. */
export async function getLocale(): Promise<Locale> {
  const jar = await cookies()
  const v = jar.get(LOCALE_COOKIE)?.value
  return isLocale(v) ? v : DEFAULT_LOCALE
}
