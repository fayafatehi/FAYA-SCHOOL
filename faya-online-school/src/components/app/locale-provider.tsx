"use client"

import { createContext, useContext } from "react"
import type en from "@/lib/i18n/dictionaries/en"

export type Dictionary = typeof en

export type Locale = "en" | "ar"

interface LocaleContextValue {
  locale: Locale
  dict: Dictionary
  dir: "ltr" | "rtl"
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  dir: "ltr",
  dict: undefined as unknown as Dictionary,
})

export function LocaleProvider({
  locale,
  dict,
  children,
}: {
  locale: Locale
  dict: Dictionary
  children: React.ReactNode
}) {
  return (
    <LocaleContext.Provider value={{ locale, dict, dir: locale === "ar" ? "rtl" : "ltr" }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale() {
  return useContext(LocaleContext)
}

/** Convenience hook: t.nav.dashboard */
export function useT() {
  return useContext(LocaleContext).dict
}
