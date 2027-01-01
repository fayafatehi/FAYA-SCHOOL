import { getFreshSession } from "@/lib/auth/fresh-session"
import { listVisibleAnnouncements } from "@/lib/announcements"
import { eventAudienceWhere } from "@/lib/events"
import { db } from "@/lib/prisma"
import { GENERAL_LOG } from "@/lib/audit"
import { getLocale, getDictionary } from "@/lib/i18n"
import { staffHasPermission } from "@/lib/student-access"
import { welfareAssignmentComplete } from "@/lib/concern-access"
import { toDateString } from "@/lib/utils"
import { ForbiddenScreen } from "@/components/app/forbidden"
import { StatCards, DashboardCharts, ActivityPanel, EventsPanel, AnnouncementsPanel, EarlyWarningPanel } from "@/components/app/dashboard-panels"
import { computeEarlyWarningRows, loadEarlyWarningStudents } from "@/lib/early-warning-server"


export default async function AdminDashboardPage() {
  const session = await getFreshSession()
  const locale = await getLocale()
  const dict = getDictionary(locale)

  if (!session || !staffHasPermission(session.roles, "dashboard:read")) {
    return <ForbiddenScreen />
  }

  const now = new Date()
  const since = new Date(now)
  since.setDate(since.getDate() - 13)
  since.setHours(0, 0, 0, 0)

  const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })

  const [school, studentCount, staffCount, activeClassCount, attendanceGroups, invoiceAgg, paymentAgg, refundAgg, gradeCounts, recentLogs, events, announcements] =
    await Promise.all([
      db.school.findFirst(),
      db.student.count({ where: { status: "ACTIVE" } }),
      db.employee.count({ where: { status: "ACTIVE" } }),
      db.classRoom.count({ where: { isActive: true, academicYearId: activeYear?.id ?? undefined } }),
      db.attendanceRecord.findMany({
        where: { session: { date: { gte: since } } },
        select: { status: true, session: { select: { date: true } } },
      }),
      db.invoice.aggregate({
        where: { status: { notIn: ["CANCELLED", "DRAFT"] } },
        _sum: { total: true, credited: true },
      }),
      db.payment.aggregate({ _sum: { amount: true } }),
      // M3: money that actually left again — refunds marked as paid.
      db.refund.aggregate({ where: { status: "PAID" }, _sum: { amount: true } }),
      db.student.groupBy({
        by: ["currentClassRoomId"],
        where: { status: "ACTIVE", currentClassRoomId: { not: null } },
        _count: { _all: true },
      }),
      db.auditLog.findMany({ where: GENERAL_LOG, orderBy: { createdAt: "desc" }, take: 6, include: { user: { select: { fullName: true } } } }),
      db.event.findMany({ where: { startAt: { gte: now }, ...eventAudienceWhere(session) }, orderBy: { startAt: "asc" }, take: 5 }),
      listVisibleAnnouncements(session, 4, now),
    ])

  // Attendance trend per day
  const dayBuckets = new Map<string, { present: number; total: number }>()
  for (let i = 0; i < 14; i++) {
    const d = new Date(since)
    d.setDate(d.getDate() + i)
    dayBuckets.set(toDateString(d), { present: 0, total: 0 })
  }
  for (const r of attendanceGroups) {
    const key = toDateString(r.session.date)
    const b = dayBuckets.get(key)
    if (!b) continue
    b.total += 1
    if (r.status === "PRESENT" || r.status === "LATE") b.present += 1
  }
  const attendanceTrend = Array.from(dayBuckets.entries()).map(([day, v]) => ({
    day: day.slice(5), // MM-DD
    rate: v.total > 0 ? Math.round((v.present / v.total) * 100) : 0,
  }))
  const marked = attendanceTrend.filter((d) => d.rate > 0)
  const avgAttendance = marked.length > 0 ? Math.round(marked.reduce((s, d) => s + d.rate, 0) / marked.length) : 0

  // Students by grade level
  const classIds = gradeCounts.map((g) => g.currentClassRoomId as string)
  const classes = classIds.length
    ? await db.classRoom.findMany({
        where: { id: { in: classIds } },
        select: { id: true, gradeLevel: { select: { level: true, name: true, nameAr: true } } },
      })
    : []
  const byLevel = new Map<number, number>()
  for (const g of gradeCounts) {
    const cls = classes.find((c) => c.id === g.currentClassRoomId)
    if (!cls) continue
    byLevel.set(cls.gradeLevel.level, (byLevel.get(cls.gradeLevel.level) ?? 0) + g._count._all)
  }
  const studentsByGrade = Array.from(byLevel.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([level, count]) => ({
      grade: locale === "ar" ? `ص${level}` : `G${level}`,
      students: count,
    }))

  // Finance — M3: invoiced minus credited (credit notes), received minus
  // given back (refunds marked as paid), and the owed from the one rule.
  const creditedTotal = invoiceAgg._sum.credited ?? 0
  const invoicedTotal = (invoiceAgg._sum.total ?? 0) - creditedTotal
  const paidTotal = (paymentAgg._sum.amount ?? 0) - (refundAgg._sum.amount ?? 0)
  const outstanding = Math.max(0, invoicedTotal - paidTotal)

  // FUT-06: early difficulty warning for users holding grades:read. Rendered
  // only when someone is actually at non-LOW risk.
  // S6.5: the same scoped loader the API route uses — a teacher sees their own
  // classes only, not the whole school.
  // The STAFF roles decide: a PARENT role holds grades:read for the own child
  // and must not open the whole school to, say, an accountant who is a parent.
  const allWarnings = staffHasPermission(session.roles, "grades:read") ? await computeEarlyWarningRows(await loadEarlyWarningStudents({ sub: session.sub, roles: session.roles })) : null
  // Every student is counted, but the browser only needs the few it shows.
  const earlyWarning = allWarnings && { ...allWarnings, rows: allWarnings.rows.slice(0, 5) }

  // K1: while nobody is named, reports save and wait for the principal — the
  // administrator and the principal must see that at a glance.
  const welfareComplete = (await welfareAssignmentComplete()).complete
  const showWelfareWarning = !welfareComplete && (session.roles.includes("SCHOOL_ADMIN") || session.roles.includes("PRINCIPAL"))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{dict.dashboard.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {dict.dashboard.greeting}, {locale === "ar" && session.nameAr ? session.nameAr : session.name}
        </p>
      </div>

      {showWelfareWarning && (
        <div className="border-destructive/50 bg-destructive/10 text-destructive rounded-lg border px-4 py-3 text-sm" data-testid="welfare-warning">
          <span className="font-medium">{dict.concerns.noOfficerWarning}</span>{" "}
          <a href="/admin/settings" className="underline">{dict.concerns.noOfficerAction}</a>
        </div>
      )}

      <StatCards
        locale={locale}
        dict={dict}
        stats={{
          studentCount,
          staffCount,
          classCount: activeClassCount,
          activeYear: activeYear ? activeYear.name : "—",
          avgAttendance,
          paidTotal,
          outstanding,
        }}
      />

      <DashboardCharts
        locale={locale}
        dict={dict}
        attendanceTrend={attendanceTrend}
        studentsByGrade={studentsByGrade}
        collected={paidTotal}
        outstanding={outstanding}
      />

      {earlyWarning && earlyWarning.summary.high + earlyWarning.summary.medium > 0 && (
        <EarlyWarningPanel dict={dict} locale={locale} data={earlyWarning} />
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <ActivityPanel dict={dict} locale={locale} logs={recentLogs.map((l) => ({
          id: l.id,
          action: l.action,
          entity: l.entity,
          user: l.user?.fullName ?? null,
          createdAt: l.createdAt.toISOString(),
        }))} />
        <EventsPanel dict={dict} locale={locale} events={events.map((e) => ({
          id: e.id,
          title: e.title,
          titleAr: e.titleAr,
          type: e.type,
          startAt: e.startAt.toISOString(),
        }))} />
        <AnnouncementsPanel dict={dict} locale={locale} items={announcements.map((a) => ({
          id: a.id,
          title: a.title,
          titleAr: a.titleAr,
          body: a.body,
          bodyAr: a.bodyAr,
          pinned: a.pinned,
        }))} />
      </div>
    </div>
  )
}
