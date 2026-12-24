import { Suspense } from "react"
import Image from "next/image"
import Link from "next/link"

import { listVisibleAnnouncements } from "@/lib/announcements"
import { eventAudienceWhere } from "@/lib/events"
import { db } from "@/lib/prisma"
import { getLocale, getDictionary } from "@/lib/i18n"
import { formatDate } from "@/lib/utils"
import { FayaIcon } from "@/components/brand/icons"
import { Closing, Commitments, ConnectionLevels, Stages } from "@/components/site/sections"
import { SiteShell } from "@/components/site/site-shell"
import { Tx } from "@/components/site/site-text"
import { APPLICATIONS_OPEN, DAY, DETAILS, HERO, LIVE, NOT_OPEN, SAFETY_SUMMARY, STAGES } from "@/lib/site/content"
import { siteMetadata } from "@/lib/site/metadata"

export const generateMetadata = () => siteMetadata("home")

export default function PublicHomePage() {
  return (
    <Suspense fallback={<PublicSiteSkeleton />}>
      <PublicHomeContent />
    </Suspense>
  )
}

function PublicSiteSkeleton() {
  return (
    <div className="bg-background min-h-screen">
      <div className="bg-card h-16" />
      <div className="bg-sidebar h-64" />
      <div className="mx-auto max-w-6xl animate-pulse space-y-6 p-8">
        <div className="bg-muted h-40 rounded-xl" />
        <div className="bg-muted h-24 rounded-xl" />
        <div className="bg-muted h-24 rounded-xl" />
      </div>
    </div>
  )
}

async function getUpcomingEvents() {
  const events = await db.event.findMany({
    where: { startAt: { gte: new Date() }, ...eventAudienceWhere(null) },
    orderBy: { startAt: "asc" },
    take: 4,
  })
  return events.map((e) => ({ id: e.id, title: e.title, titleAr: e.titleAr, type: e.type, startAt: e.startAt.toISOString() }))
}

async function PublicHomeContent() {
  const locale = await getLocale()
  const dict = getDictionary(locale)
  const pub = dict.public
  const ar = locale === "ar"

  const [studentCount, teacherCount, classCount, announcements, events] = await Promise.all([
    db.student.count({ where: { status: "ACTIVE" } }),
    db.employee.count({ where: { isTeacher: true, status: "ACTIVE" } }),
    db.classRoom.count({ where: { isActive: true } }),
    listVisibleAnnouncements(null, 3),
    getUpcomingEvents(),
  ])

  const counts = [
    { label: LIVE.students, value: studentCount },
    { label: LIVE.teachers, value: teacherCount },
    { label: LIVE.classes, value: classCount },
  ]

  return (
    <SiteShell page="home" locale={locale}>
      <section className="hero on-teal">
        <div>
          <h1>{HERO.title[locale]}</h1>
          <p>{HERO.body[locale]}</p>
          <div className="btns">
            <Link className="btn go" href="/admissions">
              {HERO.apply[locale]}
            </Link>
            <Link className="btn line" href="/classes">
              {HERO.classes[locale]}
            </Link>
          </div>
          <p className="when">
            {!APPLICATIONS_OPEN && `${NOT_OPEN.title[locale]} `}
            {HERO.opening[locale]}
            <Tx value={DETAILS.openingDate} locale={locale} />
          </p>
        </div>
        <Image unoptimized priority className="art" src="/brand/site/hero.svg" alt="" width={658} height={441} />
      </section>

      <section className="band">
        <h2>{DAY.title[locale]}</h2>
        <p className="lead">{DAY.body[locale]}</p>
        <ol className="day">
          {DAY.steps.map((step) => (
            <li key={step.icon}>
              <FayaIcon name={step.icon} />
              <h3>{step.title[locale]}</h3>
              <p>{step.body[locale]}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="band tint">
        <h2>{STAGES.title[locale]}</h2>
        <Stages items={STAGES.items} locale={locale} />
        <Link className="more" href="/learning">
          {STAGES.more[locale]}
        </Link>
      </section>

      <section className="band">
        <ConnectionLevels locale={locale} />
      </section>

      <section className="band deep on-teal">
        <h2>{SAFETY_SUMMARY.title[locale]}</h2>
        <p className="lead">{SAFETY_SUMMARY.body[locale]}</p>
        <Commitments items={SAFETY_SUMMARY.items} locale={locale} />
        <Link className="more" href="/safety">
          {SAFETY_SUMMARY.more[locale]}
        </Link>
      </section>

      {/* Counts, notices and events come from the school system. */}
      <section className="band" id="announcements">
        <h2>{LIVE.title[locale]}</h2>
        <dl className="counts">
          {counts.map((c) => (
            <div key={c.label.en}>
              <dt>{c.label[locale]}</dt>
              <dd>{c.value}</dd>
            </div>
          ))}
        </dl>
        <div className="live">
          <div>
            <h3>{pub.announcementsTitle}</h3>
            {announcements.length === 0 ? (
              <p className="lead">{dict.dashboard.noAnnouncements}</p>
            ) : (
              <ul className="notices" data-testid="home-announcements">
                {announcements.map((a) => (
                  <li key={a.id}>
                    <h4>{ar ? a.titleAr : a.title}</h4>
                    <p>{ar ? a.bodyAr : a.body}</p>
                    <p className="date">
                      {a.pinned && `${LIVE.pinned[locale]} · `}
                      {formatDate(a.publishAt, locale)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3>{pub.eventsTitle}</h3>
            {events.length === 0 ? (
              <p className="lead">{dict.dashboard.noEvents}</p>
            ) : (
              <ul className="notices">
                {events.map((e) => (
                  <li key={e.id}>
                    <h4>{ar && e.titleAr ? e.titleAr : e.title}</h4>
                    <p className="date">
                      {formatDate(e.startAt, locale)} · {LIVE.eventTypes[e.type]?.[locale] ?? e.type}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <Closing locale={locale} />
    </SiteShell>
  )
}
