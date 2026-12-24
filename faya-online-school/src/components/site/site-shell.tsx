import Link from "next/link"

import "./site.css"
import { BrandLogo } from "@/components/brand/logo"
import { SiteLanguageLink } from "@/components/site/site-language-link"
import { Tx } from "@/components/site/site-text"
import type { Locale } from "@/lib/i18n/shared"
import { DETAILS, NAV, SCHOOL_NAME, SITE_PAGES, UI, sitePath, type SitePage } from "@/lib/site/content"

function NavLinks({ locale, current, pages }: { locale: Locale; current: SitePage; pages: readonly SitePage[] }) {
  return pages.map((page) => (
    <Link key={page} href={sitePath(page)} aria-current={page === current ? "page" : undefined}>
      {NAV[page][locale]}
    </Link>
  ))
}

/** Draft notice, header and footer around every public page. */
export function SiteShell({ page, locale, children }: { page: SitePage; locale: Locale; children: React.ReactNode }) {
  const school = SCHOOL_NAME[locale]
  return (
    <div className="site" data-testid="public-site">
      <a className="skip" href="#main">
        {UI.skip[locale]}
      </a>
      <p className="draft">{UI.draft[locale]}</p>
      <header className="top">
        <Link className="brand" href="/">
          <BrandLogo variant={locale} alt={school} className="logo" />
        </Link>
        <nav className="nav" aria-label={UI.pages[locale]}>
          <NavLinks locale={locale} current={page} pages={SITE_PAGES.slice(1)} />
        </nav>
        <SiteLanguageLink />
        <Link className="btn main signin" href="/login">
          {UI.signIn[locale]}
        </Link>
        <details className="menu">
          <summary>{UI.menu[locale]}</summary>
          <nav aria-label={UI.menu[locale]}>
            <NavLinks locale={locale} current={page} pages={SITE_PAGES} />
            <Link href="/login">{UI.signIn[locale]}</Link>
          </nav>
        </details>
      </header>

      <main id="main">{children}</main>

      <footer className="foot on-teal">
        <div className="cols">
          <div>
            <BrandLogo variant="bilingual" on="teal" alt={`${SCHOOL_NAME.en} / ${SCHOOL_NAME.ar}`} className="logo" />
            <p>{UI.tagline[locale]}</p>
          </div>
          <div>
            <h2>{UI.pages[locale]}</h2>
            <ul>
              {(["learning", "classes", "safety", "admissions"] as const).map((p) => (
                <li key={p}>
                  <Link href={sitePath(p)}>{NAV[p][locale]}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>{UI.reach[locale]}</h2>
            <ul>
              {[DETAILS.phone, DETAILS.email, DETAILS.address].map((detail) => (
                <li key={detail.en}>
                  <Tx value={detail} locale={locale} />
                </li>
              ))}
              <li>
                {UI.portal[locale]}: <Link href="/login">{UI.signIn[locale]}</Link>
              </li>
            </ul>
          </div>
        </div>
        <p className="end">
          {school}. {UI.privacy[locale]}: <Tx value={DETAILS.privacyNotice} locale={locale} />
        </p>
      </footer>
    </div>
  )
}
