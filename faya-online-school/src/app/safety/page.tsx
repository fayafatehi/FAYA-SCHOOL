import Link from "next/link"

import { PageHead } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { db } from "@/lib/prisma"
import { getFreshSession } from "@/lib/auth/fresh-session"
import { getLocale } from "@/lib/i18n"
import { SAFETY } from "@/lib/site/content"
import { welfareSetting } from "@/lib/concern-settings"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("safety")

export default async function SafetyPage() {
  const locale = await getLocale()
  // K1: the work contact the school entered replaces the marked gap, and the
  // report form is one tap away for every signed-in person.
  const workPhone = await welfareSetting(db)
  const session = await getFreshSession()
  return (
    <SiteShell page="safety" locale={locale}>
      <PageHead title={SAFETY.title} body={SAFETY.body} art="night" locale={locale} />
      <section className="band">
        <div className="plain">
          {SAFETY.groups.map((group) => (
            <div key={group.title.en}>
              <h2>{group.title[locale]}</h2>
              <ul className="list">
                {group.rules.map((rule) => (
                  <li key={rule.en}>{rule[locale]}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <section className="band deep on-teal">
        <h2>{SAFETY.concernTitle[locale]}</h2>
        <p className="lead">
          {SAFETY.concern[locale]}
          {workPhone ? (
            <span dir="ltr" className="font-medium">{workPhone}</span>
          ) : (
            <span className="italic opacity-70">{locale === "ar" ? SAFETY.concernContact.ar : SAFETY.concernContact.en}</span>
          )}
        </p>
        <p className="lead">{SAFETY.emergency[locale]}</p>
        {session && (
          <p className="lead">
            <Link href="/safety/report" className="underline" data-testid="safety-report-link">
              {locale === "ar" ? "الإبلاغ عن مخاوف" : "Report a concern"} →
            </Link>
          </p>
        )}
      </section>
    </SiteShell>
  )
}
