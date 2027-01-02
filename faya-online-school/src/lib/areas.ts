// U4: the areas a school can hide. One file lists everything, so a new page
// cannot be forgotten (a test walks every route file and page by itself and
// fails when one belongs to no area and is not named as always open).
//
// A hidden area is closed on the SERVER: its APIs answer 404 AREA_OFF and
// its pages say the school does not use it — for SUPER_ADMIN too. Nothing is
// deleted; switched on again, everything is as it was.
//
// CANNOT be hidden (and the list below says so): sign-in, students,
// attendance, classes, homework, exams, grades, report cards, courses,
// messages, finance, concerns, consents, health, staff, import, users,
// settings, the audit log. The phone apps use courses, lessons, homework,
// exams, messages, absences and report cards.
import { Prisma, PrismaClient } from "@prisma/client"

import { db } from "@/lib/prisma"


export const HIDDEN_AREAS_SETTING_KEY = "hidden_areas"

export interface HideableArea {
  /** The key stored in the setting and used by the screens. */
  key: string
  /** The English/Arabic name the screens show. */
  name: string
  nameAr: string
  /** The API paths that belong to the area (prefix match on the pathname). */
  apiPrefixes: string[]
  /** The pages that belong to the area (prefix match on the pathname). */
  pagePaths: string[]
  /** True when the area also has a school-level switch that must be on
   *  (the AI helper: the written agreement). */
  needsSchoolSwitch?: boolean
}

export const HIDEABLE_AREAS: HideableArea[] = [
  {
    key: "library",
    name: "Library",
    nameAr: "المكتبة",
    apiPrefixes: ["/api/v1/library", "/api/v1/books"],
    pagePaths: ["/admin/library"],
  },
  {
    key: "bus",
    name: "School bus",
    nameAr: "حافلة المدرسة",
    apiPrefixes: ["/api/v1/transport", "/api/v1/vehicles"],
    pagePaths: ["/admin/transport", "/track", "/bus"],
  },
  {
    key: "payroll",
    name: "Payroll",
    nameAr: "الرواتب",
    apiPrefixes: ["/api/v1/hr/payroll-runs", "/api/v1/payroll", "/api/v1/hr/salaries"],
    pagePaths: ["/admin/hr/payroll", "/admin/hr/payroll-runs", "/admin/payroll", "/admin/hr/salaries"],
  },
  {
    key: "ai-helper",
    name: "AI helper",
    nameAr: "المساعد الذكي",
    apiPrefixes: ["/api/v1/assistant"],
    pagePaths: ["/admin/ai", "/portal/ai", "/study", "/admin/assistant"],
    needsSchoolSwitch: true,
  },
  {
    key: "badges-portfolio",
    name: "Badges and portfolio",
    nameAr: "الشارات والسجل",
    apiPrefixes: ["/api/v1/badges", "/api/v1/students/[id]/portfolio", "/api/v1/portfolio"],
    pagePaths: ["/admin/badges", "/admin/portfolio", "/portal/achievements", "/portal/portfolio"],
  },
  {
    key: "lesson-plans",
    name: "Lesson plans",
    nameAr: "خطط الدروس",
    apiPrefixes: ["/api/v1/lesson-plans", "/api/v1/lessons/plans"],
    pagePaths: ["/admin/lesson-plans", "/lessons/plans"],
  },
  {
    key: "live-classes",
    name: "Live classes",
    nameAr: "الحصص المباشرة",
    apiPrefixes: ["/api/v1/live", "/api/v1/live-classes"],
    pagePaths: ["/admin/live", "/portal/live", "/live"],
  },
  {
    key: "online-payments",
    name: "Online payments",
    nameAr: "الدفع الإلكتروني",
    apiPrefixes: ["/api/v1/online-payments", "/api/v1/online_payments"],
    pagePaths: ["/admin/online-payments", "/portal/pay"],
  },
  {
    key: "webhooks",
    name: "Webhooks",
    nameAr: "خطافات الويب",
    apiPrefixes: ["/api/v1/webhooks"],
    pagePaths: ["/admin/webhooks", "/admin/integrations"],
  },
]

/** What looks like it belongs to an area but does NOT — always open when its
 *  neighbours are hidden (U4 point 6):
 *  - the school's wallets (online-payments/wallets) belong to the money work;
 *  - staff, leave and staff attendance stay when payroll is hidden;
 *  - who may pick up a child stays with the child when the bus is hidden
 *    (and the blocked-guardian check everywhere);
 *  - the bus device endpoints are device-facing, but they close with the bus. */
export const ALWAYS_OPEN_API: string[] = [
  "/api/v1/online-payments/wallets",
  "/api/v1/transport/pickup-people",
  "/api/v1/transport/summary",
  "/api/v1/transport/signatures",
  "/api/v1/transport/students",
  "/api/v1/hr/payroll-grades-placeholder",
]

export const ALWAYS_OPEN_PAGES: string[] = [
  "/admin/hr",
  "/admin/staff",
  "/admin/finance",
]

/** The pages the school CANNOT hide, named here for the walker: the admin
 *  and portal pages outside the hideable areas' page paths above. */
export const NON_HIDEABLE_PAGES = [
  "/admin/academics", "/admin/admissions", "/admin/attendance", "/admin/calendar", "/admin/concerns",
  "/admin/consents", "/admin/dashboard", "/admin/discipline", "/admin/exams", "/admin/finance",
  "/admin/grades", "/admin/health", "/admin/hr", "/admin/import", "/admin/lms", "/admin/messages",
  "/admin/settings", "/admin/staff", "/admin/students", "/admin/timetable", "/admin/users",
  "/admin/verify", "/admin/logs", "/admin/report-cards", "/admin/courses", "/admin/subjects",
  "/admin/terms", "/admin/classes", "/admin/assignments", "/admin/homework", "/admin/question-bank",
  "/admin/notifications", "/admin/payments", "/admin/refunds", "/admin/reports", "/admin/roles",
  "/admin/achievements", "/admin/announcements", "/admin/audit", "/admin/invitations", "/admin/notify",
  "/admin/sessions", "/admin",
  "/portal", "/portal/report-cards", "/portal/credit-notes", "/portal/receipts", "/portal/achievements",
  "/portal/messages", "/portal/consents", "/portal/portal",
]

/**
 * U4: the modules that CANNOT be hidden, named here (the comment above is
 * the promise; this list is what the walker checks). A route that matches
 * neither a hideable area nor one of these prefixes fails the walker test.
 */
export const NON_HIDEABLE_API_PREFIXES = [
  "/api/health",
  "/api/v1/academic-years", "/api/v1/admissions", "/api/v1/announcements", "/api/v1/appointments",
  "/api/v1/assignments", "/api/v1/attendance", "/api/v1/audit", "/api/v1/auth", "/api/v1/badges",
  "/api/v1/calendar", "/api/v1/cards", "/api/v1/classes", "/api/v1/concerns", "/api/v1/consents",
  "/api/v1/courses", "/api/v1/discipline", "/api/v1/discussions", "/api/v1/documents", "/api/v1/events",
  "/api/v1/exams", "/api/v1/finance", "/api/v1/grades", "/api/v1/gradebook", "/api/v1/health",
  "/api/v1/hr", "/api/v1/import", "/api/v1/integrations", "/api/v1/invitations", "/api/v1/lesson-plans",
  "/api/v1/lessons", "/api/v1/lms", "/api/v1/notifications", "/api/v1/notify", "/api/v1/payment-requests",
  "/api/v1/payments", "/api/v1/permission-requests", "/api/v1/portal", "/api/v1/practice", "/api/v1/print",
  "/api/v1/push", "/api/v1/question-bank", "/api/v1/refunds", "/api/v1/reports", "/api/v1/roles",
  "/api/v1/sessions", "/api/v1/settings", "/api/v1/setup", "/api/v1/staff", "/api/v1/staff-attendance",
  "/api/v1/students", "/api/v1/subjects", "/api/v1/terms", "/api/v1/timetable", "/api/v1/users",
  "/api/v1/verify", "/api/v1/health", "/api/v1/progress", "/api/v1/reading", "/api/v1/flashcards",
  "/api/v1/analytics", "/api/v1/leave-requests", "/api/v1/messages", "/api/v1/reminders",
  "/api/v1/report-cards", "/api/v1/message-templates", "/api/v1/assistant",
  "/api/v1/practice-attempts", "/api/v1/scholarships", "/api/v1/refund", "/api/v1/concern-rules",
]

export type HiddenAreas = Set<string>

/** The school's hidden areas, read once per request (one tiny query). */
export async function hiddenAreas(client: Prisma.TransactionClient | PrismaClient): Promise<HiddenAreas> {
  const row = await client.setting.findUnique({ where: { key: HIDDEN_AREAS_SETTING_KEY } })
  if (!row) return new Set()
  try {
    const parsed = JSON.parse(row.value)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((x: unknown) => typeof x === "string" && HIDEABLE_AREAS.some((a) => a.key === x)))
  } catch {
    return new Set()
  }
}

function matches(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(`${p}?`))
}

/** The area a pathname belongs to, or null when it is not area-owned. An
 *  always-open path wins over its area's prefix. */
export function areaOfPath(pathname: string, kind: "api" | "page"): HideableArea | null {
  const always = kind === "api" ? ALWAYS_OPEN_API : ALWAYS_OPEN_PAGES
  if (always.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null
  for (const area of HIDEABLE_AREAS) {
    if (matches(pathname, kind === "api" ? area.apiPrefixes : area.pagePaths)) return area
  }
  return null
}

/** 404 AREA_OFF: the server's answer for a hidden area's API — for
 *  SUPER_ADMIN too. */
export function isAreaOff(pathname: string, kind: "api" | "page", hidden: HiddenAreas): boolean {
  const area = areaOfPath(pathname, kind)
  if (!area) return false
  return hidden.has(area.key)
}

/** The "Small start" preset: library, payroll, AI helper, webhooks, badges
 *  and lesson plans — the person still has to save. */
export const SMALL_START_AREAS = ["library", "payroll", "ai-helper", "webhooks", "badges-portfolio", "lesson-plans"]

/** What is in use, for the screen's warning before hiding (U4 point 7).
 *  Open payments and a payroll run that wait STOP the hide; the rest only
 *  warn and need a second press. */
export async function areaUsage(): Promise<Record<string, { label: string; count: number; blocks: boolean }>> {
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)
  const [openLoans, payrollWaiting, paymentsWaiting, busToday] = await Promise.all([
    db.bookLoan.count({ where: { returnedAt: null } }),
    db.payrollRun.count({ where: { status: { notIn: ["DRAFT", "PROCESSED", "CANCELLED"] } } }),
    db.paymentIntent.count({ where: { status: { in: ["PENDING", "AWAITING_CONFIRMATION"] } } }),
    db.transportHandoverSignature.count({ where: { capturedAt: { gte: dayStart } } }),
  ])
  return {
    bus: { label: "children on a bus today", count: Number(busToday), blocks: false },
    library: { label: "open book loans", count: openLoans, blocks: false },
    payroll: { label: "payroll runs that wait", count: payrollWaiting, blocks: payrollWaiting > 0 },
    "online-payments": { label: "online payments that wait for confirmation", count: paymentsWaiting, blocks: paymentsWaiting > 0 },
  }
}
