import type { Metadata } from "next"
import { Alexandria, IBM_Plex_Sans_Arabic } from "next/font/google"
import { Toaster } from "sonner"

import "./globals.css"
import { Providers } from "@/components/app/providers"
import { LocaleProvider } from "@/components/app/locale-provider"
import { getLocale, getDictionary, dir, type Locale } from "@/lib/i18n"

const alexandria = Alexandria({
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-display",
  display: "swap",
})

const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
})

export const metadata: Metadata = {
  title: {
    default: "FAYA Online School",
    template: "%s | FAYA Online School",
  },
  description: "Bilingual school management and online learning platform — Arabic and English.",
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale: Locale = await getLocale()
  const dict = getDictionary(locale)

  return (
    <html lang={locale} dir={dir(locale)} suppressHydrationWarning>
      <body className={`${alexandria.variable} ${plexArabic.variable} antialiased`}>
        <Providers>
          <LocaleProvider locale={locale} dict={dict}>
            {children}
          </LocaleProvider>
          <Toaster position={locale === "ar" ? "bottom-left" : "bottom-right"} richColors closeButton />
        </Providers>
      </body>
    </html>
  )
}
