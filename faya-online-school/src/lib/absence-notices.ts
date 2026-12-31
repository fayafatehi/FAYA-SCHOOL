// K4 (plan v3): absence messages — the family hears the same day.
//
// The rules, in one place:
//  - when a record BECOMES ABSENT (a fresh ABSENT, not LATE, not EXCUSED)
//    and the session date is TODAY in the school's time zone, every guardian
//    of that child who is not blocked is queued one message;
//  - a child who is no longer ACTIVE is never queued;
//  - the queue rows are written INSIDE the attendance transaction — the
//    unique key (child, guardian, day, kind, channel) makes three saves and
//    two simultaneous saves produce ONE message; the sending happens AFTER
//    the transaction so attendance can never fail or wait on a message;
//  - when the teacher corrects ABSENT to PRESENT or LATE on the same day,
//    the guardians who were told get ONE correction. A second ABSENT the
//    same day does NOT re-notify: the correction already said "present
//    after all", and a same-day flip back is handled in the app, not with
//    more messages (documented choice);
//  - channels: in-app for guardians with an account; WhatsApp only when the
//    school's switch is on, the guardian consented (K2) and has a phone.
import { Prisma } from "@prisma/client"
import { db } from "@/lib/prisma"
import { getChannelsConfig } from "@/lib/notify"
import { effectiveGuardianConsent } from "@/lib/consents"
import { K4_SETTINGS } from "@/lib/absence-settings"

export type AbsenceKind = "NOTICE" | "CORRECTION"

/** The school's switches: the whole feature (in-app is on at first) and the
 *  WhatsApp channel (off at first). */
export async function absenceSwitches(): Promise<{ enabled: boolean; whatsapp: boolean }> {
  const rows = await db.setting.findMany({ where: { key: { in: [K4_SETTINGS.enabled, K4_SETTINGS.whatsapp] } } })
  const value = (key: string, fallback: string) => rows.find((r) => r.key === key)?.value ?? fallback
  return { enabled: value(K4_SETTINGS.enabled, "1") === "1", whatsapp: value(K4_SETTINGS.whatsapp, "0") === "1" }
}

/** True when the attendance date string is TODAY in the school's time zone —
 *  the school's current day (now rendered in the school's zone) compared
 *  with the date string the teacher picked. The server's own time zone
 *  never enters this comparison. */
export function isTodayInTimezone(dateString: string, now: Date, timezone: string): boolean {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" })
  return dateString === fmt.format(now)
}

/** L2.8: the date string (YYYY-MM-DD) of this moment in the school's time
 *  zone — the "current day" the screens mean when no date is sent. */
export function todayInTimezone(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

export interface AbsenceTransition {
  studentId: string
  previous: string | null // the status before this save (null = a new record)
  next: string
}

/** Computes the transitions from a save: who became ABSENT, and who was
 *  corrected away from ABSENT. */
export function absenceTransitions(records: AbsenceTransition[]): { becameAbsent: string[]; corrected: string[] } {
  const becameAbsent: string[] = []
  const corrected: string[] = []
  for (const r of records) {
    if (r.previous !== "ABSENT" && r.next === "ABSENT") becameAbsent.push(r.studentId)
    if (r.previous === "ABSENT" && (r.next === "PRESENT" || r.next === "LATE")) corrected.push(r.studentId)
  }
  return { becameAbsent, corrected }
}

/** Prepares the notice rows for one save. Everything expensive (guardian
 *  links, consents, switches, student states) happens OUTSIDE the
 *  transaction; only the insert runs inside it. */
export async function prepareAbsenceNotices(
  args: {
    schoolId: string
    dateString: string
    date: Date
    now: Date
    becameAbsent: string[]
    corrected: string[]
  },
): Promise<NoticeRow[]> {
  const { enabled, whatsapp } = await absenceSwitches()
  const school = await db.school.findFirst({ select: { timezone: true } })
  if (!enabled || !isTodayInTimezone(args.dateString, args.now, school?.timezone ?? "Asia/Aden")) return []

  const rows: NoticeRow[] = []

  for (const studentId of args.becameAbsent) {
    const student = await db.student.findUnique({ where: { id: studentId }, select: { status: true } })
    if (!student || student.status !== "ACTIVE") continue
    const links = await db.studentGuardian.findMany({
      where: { studentId, accessBlocked: false },
      select: { guardianId: true, guardian: { select: { userId: true, phone: true } } },
    })
    for (const link of links) {
      if (link.guardian.userId) {
        rows.push({ schoolId: args.schoolId, studentId, guardianId: link.guardianId, guardianUserId: link.guardian.userId, date: args.date, kind: "NOTICE", channel: "IN_APP" })
      }
      if (whatsapp && link.guardian.phone && (await guardianWhatsAppConsent(link.guardianId))) {
        rows.push({ schoolId: args.schoolId, studentId, guardianId: link.guardianId, guardianUserId: link.guardian.userId, date: args.date, kind: "NOTICE", channel: "WHATSAPP" })
      }
    }
  }

  for (const studentId of args.corrected) {
    // One correction per guardian who was actually told (an existing NOTICE
    // row for this child + guardian + day).
    const toldRows = await db.absenceNotice.findMany({
      where: { studentId, date: args.date, kind: "NOTICE", status: { in: ["PENDING", "SENT"] } },
      distinct: ["guardianId"],
      select: { guardianId: true, guardianUserId: true, channel: true },
    })
    // The phone comes from the guardian row, found by id (L1.6 — accountless
    // guardians too).
    const told: { guardianId: string; guardianUserId: string | null; phone: string | null; channel: string }[] = []
    for (const r of toldRows) {
      const g = await db.guardian.findUnique({ where: { id: r.guardianId }, select: { phone: true } })
      told.push({ ...r, phone: g?.phone ?? null })
    }
    for (const g of told) {
      rows.push({ schoolId: args.schoolId, studentId, guardianId: g.guardianId, guardianUserId: g.guardianUserId, date: args.date, kind: "CORRECTION", channel: "IN_APP" })
    }
  }
  return rows
}

async function guardianWhatsAppConsent(guardianId: string): Promise<boolean> {
  const state = await effectiveGuardianConsent(guardianId, "WHATSAPP")
  return state.value === "YES"
}

type NoticeTx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

export interface NoticeRow {
  schoolId: string
  studentId: string
  guardianId: string
  guardianUserId: string | null
  date: Date
  kind: AbsenceKind
  channel: "IN_APP" | "WHATSAPP"
}

/** Writes the prepared rows INSIDE the attendance transaction. The unique
 *  key is the dedupe: PostgreSQL honours skipDuplicates, SQLite ignores it,
 *  so a collision falls back to per-row inserts that swallow the unique
 *  violation — either way, ONE row per child+guardian+day. */
export async function writeAbsenceNotices(tx: NoticeTx, rows: NoticeRow[]): Promise<void> {
  if (rows.length === 0) return
  // L2.3: read the notices that already exist INSIDE this transaction, and
  // write only the missing ones. The insert is raw SQL ending in ON CONFLICT
  // DO NOTHING, which works on both databases: no unique-key error can
  // happen here, so none is caught — on PostgreSQL a caught unique-key error
  // silently loses the whole transaction, attendance included.
  const existing = await tx.absenceNotice.findMany({
    where: { schoolId: rows[0].schoolId, date: rows[0].date, studentId: { in: rows.map((r) => r.studentId) } },
    select: { studentId: true, guardianId: true, kind: true, channel: true },
  })
  const existingKeys = new Set(existing.map((n) => `${n.studentId}|${n.guardianId}|${n.kind}|${n.channel}`))
  const missing = rows.filter((r) => !existingKeys.has(`${r.studentId}|${r.guardianId}|${r.kind}|${r.channel}`))

  for (const row of missing) {
    const id = randomId()
    // Prisma's $executeRaw tags each value as a parameter and works on both
    // databases; the table and column names are constants in double quotes.
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO "AbsenceNotice" ("id", "schoolId", "studentId", "guardianId", "guardianUserId", "date", "kind", "channel", "status", "createdAt")
        VALUES (${id}, ${row.schoolId}, ${row.studentId}, ${row.guardianId}, ${row.guardianUserId}, ${row.date}, ${row.kind}, ${row.channel}, 'PENDING', ${new Date()})
        ON CONFLICT ("studentId", "guardianId", "date", "kind", "channel") DO NOTHING`,
    )
  }
}

/** A cuid-shaped id generated in JavaScript (the raw insert bypasses the
 *  database default). */
function randomId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789"
  let out = "c"
  for (let i = 0; i < 24; i++) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}

export interface NoticeSendSummary {
  sent: number
  failed: number
  notConnected: number
}

/** L2.5: the senders that are running right now. The attendance routes
 *  answer BEFORE sending, so tests and diagnostics wait for these. */
export const inFlightSends: Set<Promise<unknown>> = new Set()

/** Sends every PENDING notice of one school day. Called AFTER the
 *  attendance answer; a failure marks the row and never throws.
 *
 *  L2.5: each row is CLAIMED PENDING→SENDING with a guarded update before
 *  it is sent, so two senders running at the same moment never send the
 *  same message twice, and a sender that dies leaves its rows SENDING —
 *  "Try again" takes those back after ten minutes. */
export async function sendPendingAbsenceNotices(schoolId: string, date: Date, now: Date, dateString?: string, onlyStudentIds?: string[]): Promise<NoticeSendSummary> {
  // The school day as the teacher picked it — rendered from the string, not
  // from the instant, so a server time zone can never shift the day.
  const day = dateString ?? date.toISOString().slice(0, 10)
  const summary: NoticeSendSummary = { sent: 0, failed: 0, notConnected: 0 }
  const candidates = await db.absenceNotice.findMany({
    // L2.7: a teacher's retry sends only their own classes' notices.
    where: { schoolId, date, status: "PENDING", ...(onlyStudentIds ? { studentId: { in: onlyStudentIds } } : {}) },
    select: { id: true },
  })
  const claimed: string[] = []
  for (const c of candidates) {
    // The status in the where clause is the whole race protection: whoever
    // flips PENDING first owns the row.
    const res = await db.absenceNotice.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: "SENDING", claimedAt: now } })
    if (res.count === 1) claimed.push(c.id)
  }
  const pending = claimed.length
    ? await db.absenceNotice.findMany({ where: { id: { in: claimed } }, include: { student: { select: { fullName: true, fullNameAr: true } } } })
    : []
  if (pending.length === 0) return summary

  const school = await db.school.findFirst({ select: { id: true, phone: true } })
  if (!school) return summary
  const channels = await getChannelsConfig()
  const whatsappConnected = channels.WHATSAPP.provider === "http"
  const templates = await absenceTemplates()
  const localeOf = (userId: string | null) => (userId ? (db.user.findUnique({ where: { id: userId }, select: { locale: true } }) as Promise<{ locale: string } | null>) : Promise.resolve(null))

  for (const notice of pending) {
    try {
      if (!notice.student) {
        await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "FAILED", error: "student removed" } })
        summary.failed += 1
        continue
      }
      const userLocale = await localeOf(notice.guardianUserId)
      const ar = userLocale ? (userLocale as { locale: string }).locale === "ar" : true // Arabic when not known
      const childName = ar ? notice.student.fullNameAr || notice.student.fullName : notice.student.fullName
      const text = (ar ? templates.bodyAr : templates.bodyEn)
        .replace(/\{\{studentName\}\}/g, childName)
        .replace(/\{\{date\}\}/g, new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T00:00:00Z`)))
        .replace(/\{\{schoolPhone\}\}/g, school?.phone ?? "—")
      const title = ar ? templates.titleAr : templates.titleEn

      if (notice.channel === "WHATSAPP") {
        if (!whatsappConnected) {
          await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "NOT_CONNECTED" } })
          summary.notConnected += 1
          continue
        }
        const guardian = await db.guardian.findFirst({ where: { id: notice.guardianId }, select: { phone: true } })
        const outcome = await sendWhatsapp(school.id, guardian?.phone ?? "", text)
        await db.absenceNotice.update({ where: { id: notice.id }, data: { status: outcome, sentAt: outcome === "SENT" ? now : null, error: outcome === "SENT" ? null : outcome } })
        if (outcome === "SENT") summary.sent += 1
        else summary.failed += 1
        continue
      }

      if (notice.kind === "CORRECTION") {
        // L2.6: the correction says what the child's status really is —
        // "arrived late" for LATE, "is present" for PRESENT — as a full
        // sentence in the guardian's language. A WhatsApp correction goes
        // through the same gate as the original notice.
        // The stored status comes from the attendance record itself (L2.4).
        const att = await db.attendanceRecord.findFirst({
          where: { studentId: notice.studentId ?? undefined, session: { date: notice.date } },
          select: { status: true },
        })
        const late = att?.status === "LATE"
        const correctionEn = late
          ? `${childName} arrived late today ({{date}}). Our earlier absence message was wrong.`
          : `${childName} is present today ({{date}}). Our earlier absence message was wrong.`
        const correctionAr = late
          ? `تم تسجيل وصول ${childName} متأخرًا اليوم ({{date}}). رسالة الغياب السابقة كانت خاطئة.`
          : `تم تسجيل حضور ${childName} اليوم ({{date}}). رسالة الغياب السابقة كانت خاطئة.`
        const correctionText = (ar ? correctionAr : correctionEn)
          .replace("{{date}}", new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${dateString ?? date.toISOString().slice(0, 10)}T00:00:00Z`)))
        if (notice.channel === "WHATSAPP") {
          if (!whatsappConnected) {
            await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "NOT_CONNECTED" } })
            summary.notConnected += 1
            continue
          }
          const guardian = await db.guardian.findFirst({ where: { id: notice.guardianId }, select: { phone: true } })
          const outcome = await sendWhatsapp(school.id, guardian?.phone ?? "", correctionText)
          await db.absenceNotice.update({ where: { id: notice.id }, data: { status: outcome === "SENT" ? "SENT" : "FAILED", sentAt: outcome === "SENT" ? now : null, error: outcome === "SENT" ? null : outcome } })
          if (outcome === "SENT") summary.sent += 1
          else summary.failed += 1
          continue
        }
        if (!notice.guardianUserId) {
          await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "FAILED", error: "no account" } })
          summary.failed += 1
          continue
        }
        await db.notification.create({
          data: {
            userId: notice.guardianUserId,
            title: ar ? "تصحيح الحضور" : "Attendance correction",
            titleAr: "تصحيح الحضور",
            body: correctionText,
            bodyAr: correctionText,
            type: "INFO",
            link: "/portal",
          },
        })
        await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "SENT", sentAt: now } })
        summary.sent += 1
        continue
      }
      // The absence notice (in-app or WhatsApp) — as before.
      if (!notice.guardianUserId) {
        await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "FAILED", error: "no account" } })
        summary.failed += 1
        continue
      }
      await db.notification.create({
        data: {
          userId: notice.guardianUserId,
          title,
          titleAr: title,
          body: text,
          bodyAr: text,
          type: "INFO",
          link: "/portal",
        },
      })
      await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "SENT", sentAt: now } })
      summary.sent += 1
    } catch (e) {
      await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 200) } }).catch(() => {})
      summary.failed += 1
    }
  }
  return summary
}

async function sendWhatsapp(schoolId: string, phone: string, body: string): Promise<"SENT" | "FAILED"> {
  if (!phone) return "FAILED"
  const { sendChannelMessage } = await import("@/lib/notify")
  const outcome = await sendChannelMessage({ schoolId, channel: "WHATSAPP", recipient: phone, body })
  // Only a real SENT counts — the console provider never reaches this
  // function (the caller marks NOT_CONNECTED first), so anything else is a
  // failure, never a fake "sent".
  return outcome.status === "SENT" ? "SENT" : "FAILED"
}

/** The school's absence templates: the built-in bilingual defaults, or the
 *  school's saved text. Placeholders: {{studentName}} {{date}} {{schoolPhone}}. */
export async function absenceTemplates(): Promise<{ titleEn: string; titleAr: string; bodyEn: string; bodyAr: string }> {
  const rows = await db.setting.findMany({ where: { key: { in: [K4_SETTINGS.titleEn, K4_SETTINGS.titleAr, K4_SETTINGS.bodyEn, K4_SETTINGS.bodyAr] } } })
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? ""
  return {
    titleEn: value(K4_SETTINGS.titleEn) || "Absence today",
    titleAr: value(K4_SETTINGS.titleAr) || "غياب اليوم",
    bodyEn: value(K4_SETTINGS.bodyEn) ||
      "{{studentName}} was marked absent today ({{date}}). Please answer in the app if you know the reason. Contact the school: {{schoolPhone}}.",
    bodyAr: value(K4_SETTINGS.bodyAr) ||
      "تم تسجيل {{studentName}} غائبًا اليوم ({{date}}). من فضلك أجب في التطبيق إذا كنت تعرف السبب. للتواصل مع المدرسة: {{schoolPhone}}.",
  }
}

/** How many families were told and how many could not be reached, for the
 *  attendance screen — counted per guardian, without phone numbers. A
 *  guardian counts as told when an in-app notice of theirs was SENT. */
export async function noticeOutcomeCounts(schoolId: string, date: Date, onlyStudentIds?: string[]): Promise<{ told: number; notReached: number; failed: number }> {
  const rows = await db.absenceNotice.findMany({
    // L2.7: a teacher sees the counts of their own classes only.
    where: { schoolId, date, ...(onlyStudentIds ? { studentId: { in: onlyStudentIds } } : {}) },
    select: { guardianId: true, status: true, channel: true, kind: true },
  })
  const notices = rows.filter((r) => r.kind === "NOTICE" && r.channel === "IN_APP")
  const byGuardian = new Map<string, string[]>()
  for (const r of notices) {
    byGuardian.set(r.guardianId, [...(byGuardian.get(r.guardianId) ?? []), r.status])
  }
  let told = 0
  let notReached = 0
  for (const statuses of byGuardian.values()) {
    if (statuses.includes("SENT")) told += 1
    else notReached += 1
  }
  const failed = rows.filter((r) => r.status === "FAILED").length
  return { told, notReached, failed }
}
