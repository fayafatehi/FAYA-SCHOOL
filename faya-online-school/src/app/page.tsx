import { Suspense } from "react"
import Link from "next/link"
import { School, Users, GraduationCap, Building2, Megaphone, CalendarDays, Phone, Mail, MapPin, Globe } from "lucide-react"

import { listVisibleAnnouncements } from "@/lib/announcements"
import { eventAudienceWhere } from "@/lib/events"
import { db } from "@/lib/prisma"
import { getLocale, getDictionary } from "@/lib/i18n"
import { LanguageSwitcher } from "@/components/app/language-switcher"
import { formatDate, formatMoney } from "@/lib/utils"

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
      <div className="bg-primary h-16" />
      <div className="bg-primary h-64" />
      <div className="mx-auto max-w-6xl animate-pulse space-y-6 p-8">
        <div className="bg-muted h-40 rounded-xl" />
        <div className="bg-muted h-24 rounded-xl" />
        <div className="bg-muted h-24 rounded-xl" />
      </div>
    </div>
  )
}

async function getCopyrightYear(): Promise<number> {
  return new Date().getFullYear()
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
  const year = await getCopyrightYear()
  const ar = locale === "ar"

  const [school, studentCount, teacherCount, classCount, announcements, events] = await Promise.all([
    db.school.findFirst(),
    db.student.count({ where: { status: "ACTIVE" } }),
    db.employee.count({ where: { isTeacher: true, status: "ACTIVE" } }),
    db.classRoom.count({ where: { isActive: true } }),
    listVisibleAnnouncements(null, 3),
    getUpcomingEvents(),
  ])

  const stats = [
    { icon: Users, value: String(studentCount), label: ar ? "طالب" : "Students" },
    { icon: GraduationCap, value: String(teacherCount), label: ar ? "معلم" : "Teachers" },
    { icon: Building2, value: String(classCount), label: ar ? "صف دراسي" : "Classes" },
  ]

  const programs = [
    { title: pub.programsPrimary, desc: pub.programsPrimaryDesc },
    { title: pub.programsMiddle, desc: pub.programsMiddleDesc },
    { title: pub.programsSecondary, desc: pub.programsSecondaryDesc },
  ]

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="bg-primary sticky top-0 z-40 shadow-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#F2AE1C]">
              <School className="text-[#14232B] size-5" />
            </span>
            <div className="leading-tight">
              <div className="font-display text-base font-bold text-white">{ar ? school?.nameAr : school?.name}</div>
              <div className="text-[10px] text-white/60">{pub.tagline}</div>
            </div>
          </Link>
          <nav className="mx-auto hidden items-center gap-6 text-sm text-white/85 md:flex">
            <a href="#about" className="hover:text-white">{pub.aboutTitle}</a>
            <a href="#programs" className="hover:text-white">{pub.programsTitle}</a>
            <a href="#announcements" className="hover:text-white">{pub.announcementsTitle}</a>
            <a href="#contact" className="hover:text-white">{pub.contactTitle}</a>
          </nav>
          <div className="ms-auto flex items-center gap-1 md:ms-0">
            <div className="[&_button]:text-white [&_button:hover]:bg-white/10">
              <LanguageSwitcher />
            </div>
            <Link
              href="/login"
              className="rounded-lg bg-[#F2AE1C] px-4 py-2 text-sm font-semibold text-[#14232B] shadow-sm transition hover:brightness-105"
            >
              {pub.ctaLogin}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="bg-primary relative overflow-hidden">
        <div className="bg-sidebar-accent absolute -top-24 -end-24 size-96 rounded-full opacity-40 blur-3xl" />
        <div className="bg-[#F2AE1C]/10 absolute -bottom-32 -start-16 size-96 rounded-full blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 py-20 text-center md:py-28">
          <p className="text-[#F2AE1C] mb-3 text-sm font-semibold tracking-wide">{pub.tagline}</p>
          <h1 className="font-display mx-auto max-w-3xl text-4xl font-bold leading-tight text-white md:text-5xl">{pub.heroTitle}</h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-white/75">{pub.heroSubtitle}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              href="/login"
              className="rounded-lg bg-[#F2AE1C] px-6 py-3 text-sm font-semibold text-[#14232B] shadow-lg transition hover:brightness-105"
            >
              {pub.ctaLogin}
            </Link>
            <a href="#about" className="rounded-lg border border-white/25 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10">
              {pub.aboutTitle}
            </a>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="border-b bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-3 divide-x divide-slate-100 px-4 py-8 rtl:divide-x-reverse dark:divide-slate-800">
          {stats.map((s) => {
            const Icon = s.icon
            return (
              <div key={s.label} className="flex flex-col items-center gap-1 py-2">
                <Icon className="text-primary mb-1 size-6" />
                <span className="font-display text-3xl font-bold text-[#0B4F4A] dark:text-[#35B3A5]">{s.value}</span>
                <span className="text-muted-foreground text-sm">{s.label}</span>
              </div>
            )
          })}
        </div>
      </section>

      {/* About / mission / vision */}
      <section id="about" className="bg-background py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-display text-center text-3xl font-bold">{pub.aboutTitle}</h2>
          <p className="text-muted-foreground mx-auto mt-4 max-w-3xl text-center leading-relaxed">{pub.aboutBody}</p>
          <div className="mt-10 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border bg-white p-6 dark:bg-[#122224]">
              <h3 className="text-primary font-display text-lg font-bold">{pub.missionTitle}</h3>
              <p className="text-muted-foreground mt-2 leading-relaxed">{pub.missionBody}</p>
            </div>
            <div className="rounded-xl border bg-white p-6 dark:bg-[#122224]">
              <h3 className="text-primary font-display text-lg font-bold">{pub.visionTitle}</h3>
              <p className="text-muted-foreground mt-2 leading-relaxed">{pub.visionBody}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Programs */}
      <section id="programs" className="bg-muted/50 py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-display text-center text-3xl font-bold">{pub.programsTitle}</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {programs.map((prog) => (
              <div key={prog.title} className="rounded-xl border bg-white p-6 shadow-sm transition hover:shadow-md dark:bg-[#122224]">
                <div className="bg-primary/10 text-primary mb-4 flex size-11 items-center justify-center rounded-lg">
                  <GraduationCap className="size-5" />
                </div>
                <h3 className="font-display text-lg font-bold">{prog.title}</h3>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{prog.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Announcements + Events */}
      <section id="announcements" className="bg-background py-16">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-2">
          <div>
            <h2 className="font-display mb-6 flex items-center gap-2 text-2xl font-bold">
              <Megaphone className="text-primary size-5" /> {pub.announcementsTitle}
            </h2>
            <div className="space-y-4">
              {announcements.length === 0 ? (
                <p className="text-muted-foreground text-sm">{dict.dashboard.noAnnouncements}</p>
              ) : (
                announcements.map((a) => (
                  <div key={a.id} className="rounded-xl border bg-white p-4 dark:bg-[#122224]">
                    <div className="flex items-center gap-2">
                      {a.pinned && <span className="text-[#F2AE1C]">★</span>}
                      <h3 className="font-semibold">{ar ? a.titleAr : a.title}</h3>
                    </div>
                    <p className="text-muted-foreground mt-1 line-clamp-2 text-sm">{ar ? a.bodyAr : a.body}</p>
                    <p className="text-muted-foreground/70 mt-2 text-xs">{formatDate(a.publishAt, locale)}</p>
                  </div>
                ))
              )}
            </div>
          </div>
          <div>
            <h2 className="font-display mb-6 flex items-center gap-2 text-2xl font-bold">
              <CalendarDays className="text-primary size-5" /> {pub.eventsTitle}
            </h2>
            <div className="space-y-3">
              {events.length === 0 ? (
                <p className="text-muted-foreground text-sm">{dict.dashboard.noEvents}</p>
              ) : (
                events.map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-3 rounded-xl border bg-white p-4 dark:bg-[#122224]">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{ar && e.titleAr ? e.titleAr : e.title}</div>
                      <div className="text-muted-foreground text-xs">{e.type}</div>
                    </div>
                    <span className="text-primary shrink-0 text-sm font-medium">{formatDate(e.startAt, locale)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Footer / contact */}
      <footer id="contact" className="bg-primary text-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-lg bg-[#F2AE1C]">
                <School className="text-[#14232B] size-4" />
              </span>
              <span className="font-display font-bold">{ar ? school?.nameAr : school?.name}</span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-white/70">{pub.footerNote}</p>
          </div>
          <div>
            <h3 className="font-display mb-3 font-semibold">{pub.contactTitle}</h3>
            <ul className="space-y-2 text-sm text-white/75">
              {school?.phone && (
                <li className="flex items-center gap-2" dir="ltr">
                  <Phone className="size-4" /> {school.phone}
                </li>
              )}
              {school?.email && (
                <li className="flex items-center gap-2" dir="ltr">
                  <Mail className="size-4" /> {school.email}
                </li>
              )}
              <li className="flex items-center gap-2">
                <MapPin className="size-4" /> {ar ? school?.addressAr : school?.address}
              </li>
            </ul>
          </div>
          <div>
            <h3 className="font-display mb-3 font-semibold">{pub.statsTitle}</h3>
            <div className="space-y-2 text-sm text-white/75">
              <div>
                {studentCount} {ar ? "طالب" : "students"} · {teacherCount} {ar ? "معلم" : "teachers"} · {classCount} {ar ? "صفوف" : "classes"}
              </div>
              <div className="flex items-center gap-2">
                <Globe className="size-4" /> {ar ? "العربية / الإنجليزية" : "Arabic / English"}
              </div>
            </div>
            <Link
              href="/login"
              className="mt-4 inline-block rounded-lg bg-[#F2AE1C] px-4 py-2 text-sm font-semibold text-[#14232B] transition hover:brightness-105"
            >
              {pub.ctaLogin}
            </Link>
          </div>
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs text-white/50">
          © {year} FAYA-Online-School · v0.1.0
        </div>
      </footer>
    </div>
  )
}
