import { FactTable, PageHead } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { Tx } from "@/components/site/site-text"
import { getLocale } from "@/lib/i18n"
import { CONTACT, DETAILS } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("contact")

export default async function ContactPage() {
  const locale = await getLocale()
  const { purpose, phone, whatsapp, email } = CONTACT.columns
  return (
    <SiteShell page="contact" locale={locale}>
      <PageHead title={CONTACT.title} body={CONTACT.body} art="board" locale={locale} />
      <section className="band">
        <FactTable
          columns={[purpose, phone, whatsapp, email]}
          rows={CONTACT.lines.map((line) => [line, DETAILS.phone, DETAILS.whatsapp, DETAILS.email])}
          locale={locale}
        />
      </section>
      <section className="band tint">
        <div className="plain">
          <div>
            <h2>{CONTACT.hoursTitle[locale]}</h2>
            <p>
              <Tx value={CONTACT.hours} locale={locale} />
            </p>
          </div>
          <div>
            <h2>{CONTACT.addressTitle[locale]}</h2>
            <p>
              <Tx value={DETAILS.address} locale={locale} />
            </p>
          </div>
        </div>
      </section>
    </SiteShell>
  )
}
