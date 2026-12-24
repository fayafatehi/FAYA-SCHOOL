import { Closing, Commitments, FactTable, PageHead } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { getLocale } from "@/lib/i18n"
import { ABOUT, ADMISSIONS } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("about")

export default async function AboutPage() {
  const locale = await getLocale()
  return (
    <SiteShell page="about" locale={locale}>
      <PageHead title={ABOUT.title} body={ABOUT.body} art="roofs" locale={locale} />
      <section className="band">
        <div className="plain">
          {ABOUT.statements.map((s) => (
            <div key={s.title.en}>
              <h2>{s.title[locale]}</h2>
              <p>{s.body[locale]}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="band tint">
        <h2>{ABOUT.principlesTitle[locale]}</h2>
        <Commitments items={ABOUT.principles} locale={locale} />
      </section>
      <section className="band">
        <h2>{ABOUT.peopleTitle[locale]}</h2>
        <FactTable
          columns={[ADMISSIONS.columns.item, ADMISSIONS.columns.details]}
          rows={ABOUT.people.map((r) => [r.label, r.value])}
          locale={locale}
        />
      </section>
      <Closing locale={locale} />
    </SiteShell>
  )
}
