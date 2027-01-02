// FUT-06 batch 3: HIGH-risk notification hooks.
// When a student's early-warning assessment is HIGH, the admin family
// (SUPER_ADMIN, SCHOOL_ADMIN, PRINCIPAL, ACADEMIC_MANAGER) plus the homeroom
// teachers of the student's class receive an in-app notification (the bell
// feed). Dedupe: the same student+level re-alerts at most once per window
// (7 days), tracked on the Notification rows themselves (type + student link)
// — no schema change. sendInApp() is the same fan-out the admin notify module
// uses, so delivery appears in the standard bell infrastructure.
import { db } from "@/lib/prisma"
import { sendInApp } from "@/lib/notify"
import type { EarlyWarningRow } from "@/lib/early-warning-server"

export const EW_NOTIFY_TYPE = "EARLY_WARNING_HIGH"

/** Re-alert for the same student+level at most once per window. */
export const EW_NOTIFY_WINDOW_DAYS = 7

/** Roles that receive HIGH-risk alerts (admin family with grades:read). */
export const EW_NOTIFY_ROLE_KEYS = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_MANAGER"]

export function alertWindowStart(now: Date, windowDays = EW_NOTIFY_WINDOW_DAYS): Date {
  const d = new Date(now)
  d.setDate(d.getDate() - windowDays)
  return d
}

/** Pure dedupe rule: notify if never alerted, or last alert is outside the window. */
export function shouldNotifyFor(
  lastNotificationAt: Date | null,
  now: Date,
  windowDays = EW_NOTIFY_WINDOW_DAYS
): boolean {
  if (!lastNotificationAt) return true
  return lastNotificationAt < alertWindowStart(now, windowDays)
}

function formatSignalValue(code: string, value: number): string {
  if (code === "ATTENDANCE_LOW") return `${value}%`
  if (code === "MISSING_SUBMISSIONS") return `${Math.round(value * 100)}%`
  return String(value)
}

const SIGNAL_LABELS: Record<string, { en: string; ar: string }> = {
  ATTENDANCE_LOW: { en: "low attendance", ar: "حضور منخفض" },
  OVERDUE_ASSIGNMENTS: { en: "past-due assignments", ar: "واجبات متأخرة" },
  MISSING_SUBMISSIONS: { en: "missing homework", ar: "واجبات لم تُسلَّم" },
  GRADE_DECLINE: { en: "grade decline", ar: "انخفاض الدرجات" },
  LOW_GRADES: { en: "low grades", ar: "درجات منخفضة" },
}

function signalSummary(row: EarlyWarningRow, locale: "en" | "ar"): string {
  return row.signals
    .map((s) => `${(SIGNAL_LABELS[s.code] ?? { [locale]: s.code })[locale]} ${formatSignalValue(s.code, s.value)}`)
    .join(" · ")
}

export interface NotifyOutcome {
  /** Student numbers that triggered a new alert this run. */
  notifiedStudentNos: string[]
  /** Student numbers skipped because they were alerted within the window. */
  skippedStudentNos: string[]
  notificationsCreated: number
  recipients: number
}

/**
 * Fan out HIGH-risk alerts. Rows come from computeEarlyWarningRows(); only
 * HIGH rows alert. Returns per-student outcome for the API response.
 */
export async function notifyHighRiskStudents(rows: EarlyWarningRow[]): Promise<NotifyOutcome> {
  const now = new Date()
  const high = rows.filter((r) => r.level === "HIGH")
  const outcome: NotifyOutcome = {
    notifiedStudentNos: [],
    skippedStudentNos: [],
    notificationsCreated: 0,
    recipients: 0,
  }
  if (high.length === 0) return outcome

  // Dedupe: latest EARLY_WARNING_HIGH notification per student link.
  const links = high.map((r) => `/admin/students/${r.studentId}`)
  const recent = await db.notification.findMany({
    where: { type: EW_NOTIFY_TYPE, link: { in: links } },
    orderBy: { createdAt: "desc" },
    select: { link: true, createdAt: true },
  })
  const lastByLink = new Map<string, Date>()
  for (const n of recent) {
    if (!n.link) continue
    if (!lastByLink.has(n.link)) lastByLink.set(n.link, n.createdAt)
  }

  const toAlert = high.filter((r) => shouldNotifyFor(lastByLink.get(`/admin/students/${r.studentId}`) ?? null, now))
  outcome.skippedStudentNos = high
    .filter((r) => !toAlert.includes(r))
    .map((r) => r.studentNo)
  if (toAlert.length === 0) return outcome

  // Recipients: admin family + homeroom teachers of the affected classes.
  const [roleAssignments, classRooms] = await Promise.all([
    db.userRole.findMany({
      where: { role: { key: { in: EW_NOTIFY_ROLE_KEYS } } },
      select: { userId: true },
    }),
    db.classRoom.findMany({
      where: { id: { in: Array.from(new Set(toAlert.map((r) => r.classRoom?.id).filter((v): v is string => Boolean(v)))) } },
      select: { homeroomTeacher: { select: { userId: true } } },
    }),
  ])
  const recipientIds = Array.from(
    new Set([...roleAssignments.map((a) => a.userId), ...classRooms.map((c) => c.homeroomTeacher?.userId).filter((v): v is string => Boolean(v))])
  )
  outcome.recipients = recipientIds.length
  if (recipientIds.length === 0) return outcome

  for (const row of toAlert) {
    const className = row.classRoom ? row.classRoom.name : "—"
    const classNameAr = row.classRoom?.nameAr ?? className
    const created = await sendInApp({
      userIds: recipientIds,
      title: `Early difficulty warning — ${row.fullName} (${row.studentNo})`,
      titleAr: `إنذار مبكر للصعوبات — ${row.fullNameAr ?? row.fullName} (${row.studentNo})`,
      body: `${className} · ${signalSummary(row, "en")}`,
      bodyAr: `${classNameAr} · ${signalSummary(row, "ar")}`,
      type: EW_NOTIFY_TYPE,
      link: `/admin/students/${row.studentId}`,
    })
    outcome.notificationsCreated += created
    outcome.notifiedStudentNos.push(row.studentNo)
  }

  return outcome
}
