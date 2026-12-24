import { PageHead } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { Tx } from "@/components/site/site-text"
import { getLocale } from "@/lib/i18n"
import { SAFETY } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("safety")

export default async function SafetyPage() {
  const locale = await getLocale()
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
          <Tx value={SAFETY.concernContact} locale={locale} />
        </p>
        <p className="lead">{SAFETY.emergency[locale]}</p>
      </section>
    </SiteShell>
  )
}
