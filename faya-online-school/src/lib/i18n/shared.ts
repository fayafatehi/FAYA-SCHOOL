// Client-safe i18n constants (no next/headers import here).
export const LOCALES = ["en", "ar"] as const
export type Locale = (typeof LOCALES)[number]
export const LOCALE_COOKIE = "faya_locale"
export const DEFAULT_LOCALE: Locale = "en"

export function isLocale(v: string | undefined | null): v is Locale {
  return v === "en" || v === "ar"
}

export function dir(locale: Locale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr"
}
