import { Closing, Commitments, FactTable, PageHead, Stages } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { getLocale } from "@/lib/i18n"
import { ADMISSIONS, LEARNING, STAGES } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("learning")

export default async function LearningPage() {
  const locale = await getLocale()
  return (
    <SiteShell page="learning" locale={locale}>
      <PageHead title={LEARNING.title} body={LEARNING.body} art="hills" locale={locale} />
      <section className="band">
        <h2>{STAGES.title[locale]}</h2>
        <Stages items={LEARNING.stages} locale={locale} />
      </section>
      <section className="band tint">
        <h2>{LEARNING.progressTitle[locale]}</h2>
        <Commitments items={LEARNING.progress} locale={locale} />
      </section>
      <section className="band">
        <h2>{LEARNING.curriculumTitle[locale]}</h2>
        <FactTable
          columns={[ADMISSIONS.columns.item, ADMISSIONS.columns.details]}
          rows={LEARNING.curriculum.map((r) => [r.label, r.value])}
          locale={locale}
        />
      </section>
      <Closing locale={locale} />
    </SiteShell>
  )
}
