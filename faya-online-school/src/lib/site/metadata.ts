import type { Metadata } from "next"

import { getLocale } from "@/lib/i18n"
import { DESCRIPTIONS, NAV, SCHOOL_NAME, type SitePage } from "@/lib/site/content"

/** Title and description of a public page, in the visitor's language. */
export async function siteMetadata(page: SitePage): Promise<Metadata> {
  const locale = await getLocale()
  const school = SCHOOL_NAME[locale]
  return {
    title: { absolute: page === "home" ? school : `${NAV[page][locale]} | ${school}` },
    description: DESCRIPTIONS[page][locale],
    // Draft: remove this line when the website opens to families.
    robots: { index: false },
  }
}
