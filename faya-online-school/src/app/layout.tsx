import type { Metadata, Viewport } from "next"
import { Toaster } from "sonner"

import "./globals.css"
import { Providers } from "@/components/app/providers"
import { LocaleProvider } from "@/components/app/locale-provider"
import { getLocale, getDictionary, dir, type Locale } from "@/lib/i18n"

export const metadata: Metadata = {
  title: {
    default: "FAYA Online School",
    template: "%s | FAYA Online School",
  },
  description: "Bilingual school management and online learning platform — Arabic and English.",
}

export const viewport: Viewport = {
  themeColor: "#0B4F4A",
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale: Locale = await getLocale()
  const dict = getDictionary(locale)

  return (
    <html lang={locale} dir={dir(locale)} suppressHydrationWarning>
      <body className="antialiased">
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
