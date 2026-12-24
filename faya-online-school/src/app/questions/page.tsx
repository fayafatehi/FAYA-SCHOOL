import { Closing, PageHead } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { Tx } from "@/components/site/site-text"
import { getLocale } from "@/lib/i18n"
import { QUESTIONS } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("questions")

export default async function QuestionsPage() {
  const locale = await getLocale()
  return (
    <SiteShell page="questions" locale={locale}>
      <PageHead title={QUESTIONS.title} body={QUESTIONS.body} art="sea" locale={locale} />
      <section className="band">
        <div className="faq">
          {QUESTIONS.items.map((item, i) => (
            <details key={item.question.en} open={i === 0}>
              <summary>{item.question[locale]}</summary>
              <p>
                {item.answer[locale]}
                {item.detail && <Tx value={item.detail} locale={locale} />}
              </p>
            </details>
          ))}
        </div>
      </section>
      <Closing locale={locale} />
    </SiteShell>
  )
}
