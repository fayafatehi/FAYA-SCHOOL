import { Closing, ConnectionLevels, PageHead, Steps } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { Tx } from "@/components/site/site-text"
import { getLocale } from "@/lib/i18n"
import { CLASSES } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("classes")

export default async function ClassesPage() {
  const locale = await getLocale()
  return (
    <SiteShell page="classes" locale={locale}>
      <PageHead title={CLASSES.title} body={CLASSES.body} art="desk" locale={locale} />
      <section className="band">
        <h2>{CLASSES.stepsTitle[locale]}</h2>
        <Steps items={CLASSES.steps} locale={locale} />
      </section>
      <section className="band tint">
        <ConnectionLevels locale={locale} />
      </section>
      <section className="band">
        <div className="plain">
          <div>
            <h2>{CLASSES.needsTitle[locale]}</h2>
            <ul className="list">
              {CLASSES.needs.map((need) => (
                <li key={need.en}>{need[locale]}</li>
              ))}
            </ul>
          </div>
          <div>
            <h2>{CLASSES.recordingsTitle[locale]}</h2>
            <p>
              {CLASSES.recordings[locale]}
              <Tx value={CLASSES.recordingPolicy} locale={locale} />
            </p>
          </div>
        </div>
      </section>
      <Closing locale={locale} />
    </SiteShell>
  )
}
