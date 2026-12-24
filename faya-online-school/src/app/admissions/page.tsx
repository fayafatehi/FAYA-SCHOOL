import Link from "next/link"

import { FactTable, PageHead, Steps } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { getLocale } from "@/lib/i18n"
import { ADMISSIONS } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("admissions")

export default async function AdmissionsPage() {
  const locale = await getLocale()
  return (
    <SiteShell page="admissions" locale={locale}>
      <PageHead title={ADMISSIONS.title} body={ADMISSIONS.body} art="palm" locale={locale}>
        <div className="btns">
          <Link className="btn go" href="/apply">
            {ADMISSIONS.toForm[locale]}
          </Link>
          <Link className="btn line" href="/apply#status">
            {ADMISSIONS.toStatus[locale]}
          </Link>
        </div>
      </PageHead>
      <section className="band">
        <h2>{ADMISSIONS.stepsTitle[locale]}</h2>
        <Steps items={ADMISSIONS.steps} locale={locale} />
      </section>
      <section className="band tint">
        <h2>{ADMISSIONS.factsTitle[locale]}</h2>
        <FactTable
          columns={[ADMISSIONS.columns.item, ADMISSIONS.columns.details]}
          rows={ADMISSIONS.facts.map((r) => [r.label, r.value])}
          locale={locale}
        />
      </section>
      {/* The draft site had two practice forms here. The app already has the real ones at /apply. */}
      <section className="band">
        <div className="plain">
          <div id="apply">
            <h2>{ADMISSIONS.formTitle[locale]}</h2>
            <p>{ADMISSIONS.formBody[locale]}</p>
            <div className="btns">
              <Link className="btn main" href="/apply">
                {ADMISSIONS.openForm[locale]}
              </Link>
            </div>
          </div>
          <div id="track">
            <h2>{ADMISSIONS.statusTitle[locale]}</h2>
            <p>{ADMISSIONS.statusBody[locale]}</p>
            <div className="btns">
              <Link className="btn ink" href="/apply#status">
                {ADMISSIONS.openStatus[locale]}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </SiteShell>
  )
}
