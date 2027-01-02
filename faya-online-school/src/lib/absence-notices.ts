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
//  - the last message a guardian got always matches the last status. When
//    the teacher corrects ABSENT to PRESENT or LATE on the same day, every
//    guardian who was told gets a correction on the channel that told them;
//    a message that never went out is called off instead. When the child is
//    ABSENT again after a correction went out, the absence message goes out
//    again. Saving the same status twice never sends anything twice;
//  - channels: in-app for guardians with an account; WhatsApp only when the
//    school's switch is on, the guardian consented (K2) and has a phone.
import { Prisma } from "@prisma/client"
import { db } from "@/lib/prisma"
import { getChannelsConfig } from "@/lib/notify"
import { effectiveGuardianConsent } from "@/lib/consents"
import { K4_SETTINGS } from "@/lib/absence-settings"
import { toInternationalPhone } from "@/lib/phone"
import { cleanTemplateValue } from "@/lib/whatsapp-templates"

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
    // EXCUSED counts too: the family may have been told "absent" before the
    // absence was approved. Who was really told is decided when writing.
    if ((r.previous === "ABSENT" || r.previous === "EXCUSED") && (r.next === "PRESENT" || r.next === "LATE")) corrected.push(r.studentId)
  }
  return { becameAbsent, corrected }
}

/** What one save means for the messages: the absence messages to have, and
 *  the children whose earlier absence message is no longer true. */
export interface NoticePlan {
  schoolId: string
  date: Date
  notices: NoticeRow[]
  corrected: string[]
}

/** Prepares the messages for one save. Everything expensive (guardian
 *  links, consents, switches, student states) happens OUTSIDE the
 *  transaction. Null when nothing is to be done: the feature is off, or the
 *  day is not today. */
export async function prepareAbsenceNotices(
  args: {
    schoolId: string
    dateString: string
    date: Date
    now: Date
    becameAbsent: string[]
    corrected: string[]
  },
): Promise<NoticePlan | null> {
  const { enabled, whatsapp } = await absenceSwitches()
  const school = await db.school.findFirst({ select: { timezone: true } })
  if (!enabled || !isTodayInTimezone(args.dateString, args.now, school?.timezone ?? "Asia/Aden")) return null

  const notices: NoticeRow[] = []
  for (const studentId of args.becameAbsent) {
    const student = await db.student.findUnique({ where: { id: studentId }, select: { status: true } })
    if (!student || student.status !== "ACTIVE") continue
    const links = await db.studentGuardian.findMany({
      where: { studentId, accessBlocked: false },
      select: { guardianId: true, guardian: { select: { userId: true, phone: true } } },
    })
    for (const link of links) {
      if (link.guardian.userId) {
        notices.push({ studentId, guardianId: link.guardianId, guardianUserId: link.guardian.userId, channel: "IN_APP" })
      }
      if (whatsapp && link.guardian.phone && (await guardianWhatsAppConsent(link.guardianId))) {
        notices.push({ studentId, guardianId: link.guardianId, guardianUserId: link.guardian.userId, channel: "WHATSAPP" })
      }
    }
  }
  return { schoolId: args.schoolId, date: args.date, notices, corrected: args.corrected }
}

async function guardianWhatsAppConsent(guardianId: string): Promise<boolean> {
  const state = await effectiveGuardianConsent(guardianId, "WHATSAPP")
  return state.value === "YES"
}

type NoticeTx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

export interface NoticeRow {
  studentId: string
  guardianId: string
  guardianUserId: string | null
  channel: "IN_APP" | "WHATSAPP"
}

/** Messages that have not reached anybody: they can still be called off. */
const NOT_SENT = ["PENDING", "FAILED", "NOT_CONNECTED"]
/** Messages that have gone out, or are going out at this moment. */
const GONE_OUT = ["SENDING", "SENT"]

/** Writes the messages INSIDE the attendance transaction.
 *
 *  Each child, guardian, day and channel has at most one absence message and
 *  one correction (the unique key). A message that is no longer true becomes
 *  CANCELLED, and only a CANCELLED message is ever started again. Every step
 *  is an update with the expected status in its where clause, so two people
 *  who save at the same moment never start the same message twice. */
export async function writeAbsenceNotices(tx: NoticeTx, sessionId: string, plan: NoticePlan | null): Promise<void> {
  if (!plan) return
  const { schoolId, date } = plan

  for (const row of plan.notices) {
    const key = { studentId: row.studentId, guardianId: row.guardianId, date, channel: row.channel }
    if (await insertNotice(tx, sessionId, schoolId, { ...row, kind: "NOTICE" })) continue
    // There is an absence message already. A correction that went out made it
    // untrue for the family, so it goes out again. A correction that never
    // went out is only called off: the family still reads "absent".
    await tx.absenceNotice.updateMany({ where: { ...key, kind: "CORRECTION", status: { in: NOT_SENT } }, data: { status: "CANCELLED" } })
    const undone = await tx.absenceNotice.updateMany({ where: { ...key, kind: "CORRECTION", status: { in: GONE_OUT } }, data: { status: "CANCELLED" } })
    await tx.absenceNotice.updateMany({
      where: { ...key, kind: "NOTICE", status: { in: undone.count > 0 ? ["CANCELLED", ...GONE_OUT] : ["CANCELLED"] } },
      data: { status: "PENDING", sentAt: null, claimedAt: null, error: null },
    })
  }

  if (plan.corrected.length === 0) return
  // Nobody was told yet: call the message off, so that "Try again" cannot
  // send "absent" for a child who is there.
  await tx.absenceNotice.updateMany({
    where: { studentId: { in: plan.corrected }, date, kind: "NOTICE", status: { in: NOT_SENT } },
    data: { status: "CANCELLED" },
  })
  const told = await tx.absenceNotice.findMany({
    where: { studentId: { in: plan.corrected }, date, kind: "NOTICE", status: { in: GONE_OUT } },
    select: { studentId: true, guardianId: true, guardianUserId: true, channel: true },
  })
  for (const n of told) {
    if (!n.studentId) continue
    const row = { studentId: n.studentId, guardianId: n.guardianId, guardianUserId: n.guardianUserId, channel: n.channel as NoticeRow["channel"] }
    if (await insertNotice(tx, sessionId, schoolId, { ...row, kind: "CORRECTION" })) continue
    await tx.absenceNotice.updateMany({
      where: { studentId: row.studentId, guardianId: row.guardianId, date, channel: row.channel, kind: "CORRECTION", status: "CANCELLED" },
      data: { status: "PENDING", sentAt: null, claimedAt: null, error: null },
    })
  }
}

/** Inserts one message and says whether it is new.
 *
 *  ON CONFLICT DO NOTHING works on both databases, so no unique-key error
 *  can happen inside the transaction (on PostgreSQL a caught one silently
 *  loses the whole transaction, attendance included).
 *
 *  The day is copied from the attendance session by the database itself. A
 *  date sent as a raw parameter is shifted by PostgreSQL when the database
 *  server's own time zone is not UTC, and then no sender ever finds the
 *  message. For the same reason createdAt is written by Prisma afterwards. */
async function insertNotice(tx: NoticeTx, sessionId: string, schoolId: string, row: NoticeRow & { kind: AbsenceKind }): Promise<boolean> {
  const id = randomId()
  const inserted = await tx.$executeRaw(
    Prisma.sql`INSERT INTO "AbsenceNotice" ("id", "schoolId", "studentId", "guardianId", "guardianUserId", "date", "kind", "channel", "status")
      SELECT ${id}, ${schoolId}, ${row.studentId}, ${row.guardianId}, ${row.guardianUserId}, s."date", ${row.kind}, ${row.channel}, 'PENDING'
      FROM "AttendanceSession" s WHERE s."id" = ${sessionId}
      ON CONFLICT ("studentId", "guardianId", "date", "kind", "channel") DO NOTHING`,
  )
  if (inserted === 0) return false
  await tx.absenceNotice.update({ where: { id }, data: { createdAt: new Date() } })
  return true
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

  // The result lands only on a row this sender still holds: a save that
  // called the message off in the meantime keeps the last word.
  const finish = (id: string, data: Prisma.AbsenceNoticeUpdateManyMutationInput) => db.absenceNotice.updateMany({ where: { id, status: "SENDING" }, data })

  for (const notice of pending) {
    try {
      if (!notice.student) {
        await finish(notice.id, { status: "FAILED", error: "student removed" })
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

      if (notice.channel === "WHATSAPP" && notice.kind === "NOTICE") {
        if (!whatsappConnected) {
          await finish(notice.id, { status: "NOT_CONNECTED" })
          summary.notConnected += 1
          continue
        }
        const guardian = await db.guardian.findFirst({ where: { id: notice.guardianId }, select: { phone: true } })
        const outcome = await sendWhatsapp(school.id, notice.id, notice.guardianId, guardian?.phone ?? "", text, "ABSENCE", ar ? "ar" : "en", [childName, school?.phone ?? ""])
        // U2: QUEUED — the outbox sender finishes it and FOLLOWS the notice.
        if (outcome === "QUEUED") summary.sent += 1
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
            await finish(notice.id, { status: "NOT_CONNECTED" })
            summary.notConnected += 1
            continue
          }
          const guardian = await db.guardian.findFirst({ where: { id: notice.guardianId }, select: { phone: true } })
          const outcome = await sendWhatsapp(school.id, notice.id, notice.guardianId, guardian?.phone ?? "", correctionText, notice.status.includes("LATE") || correctionText.includes("متأخرًا") ? "CORRECTION_LATE" : "CORRECTION_PRESENT", ar ? "ar" : "en", [childName, school?.phone ?? ""])
          if (outcome === "QUEUED") summary.sent += 1
          else summary.failed += 1
          continue
        }
        if (!notice.guardianUserId) {
          await finish(notice.id, { status: "FAILED", error: "no account" })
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
        await finish(notice.id, { status: "SENT", sentAt: now })
        summary.sent += 1
        continue
      }
      // The absence notice (in-app or WhatsApp) — as before.
      if (!notice.guardianUserId) {
        await finish(notice.id, { status: "FAILED", error: "no account" })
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
      await finish(notice.id, { status: "SENT", sentAt: now })
      summary.sent += 1
    } catch (e) {
      await finish(notice.id, { status: "FAILED", error: (e as Error).message.slice(0, 200) }).catch(() => {})
      summary.failed += 1
    }
  }
  return summary
}

/**
 * U2: the WhatsApp absence message goes into the SAME outbox as everything
 * else (kind ABSENCE), so timeouts, the international phone shape, the
 * retry rules and the expiry behave the same. The notice row keeps its own
 * rules and carries deliveryId — the outbox sender FOLLOWS it: the notice's
 * status tracks the delivery (UNKNOWN when nobody knows; "told" on the
 * attendance screen counts only SENT, DELIVERED or READ).
 */
async function sendWhatsapp(schoolId: string, noticeId: string, guardianId: string, phone: string, body: string, templateKind: "ABSENCE" | "CORRECTION_PRESENT" | "CORRECTION_LATE", lang: "en" | "ar", values: string[]): Promise<"QUEUED" | "FAILED"> {
  if (!phone) return "FAILED"
  const international = toInternationalPhone(phone)
  if (!international) return "FAILED" // never guessed — a bad number fails
  const { sendChannelMessage } = await import("@/lib/notify")
  const outcome = await sendChannelMessage({
    schoolId,
    channel: "WHATSAPP",
    recipient: international,
    body,
    kind: "ABSENCE",
    sourceId: guardianId,
    dedupeKey: `ABSENCE:${noticeId}:${guardianId}`,
    payload: { templateKind, lang, values: values.map(cleanTemplateValue) },
  })
  await db.absenceNotice.update({ where: { id: noticeId }, data: { deliveryId: null } }).catch(() => {})
  // The delivery row's id: find it by the dedupe key and link it.
  const delivery = await db.notificationDelivery.findUnique({ where: { dedupeKey: `ABSENCE:${noticeId}:${guardianId}` }, select: { id: true } })
  if (delivery) await db.absenceNotice.update({ where: { id: noticeId }, data: { deliveryId: delivery.id, status: "SENDING" } })
  void outcome
  return "QUEUED"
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
    where: { schoolId, date, status: { not: "CANCELLED" }, ...(onlyStudentIds ? { studentId: { in: onlyStudentIds } } : {}) },
    select: { guardianId: true, status: true, channel: true, kind: true },
  })
  // One channel is enough: a guardian without an account is told by WhatsApp.
  const notices = rows.filter((r) => r.kind === "NOTICE")
  const byGuardian = new Map<string, string[]>()
  for (const r of notices) {
    byGuardian.set(r.guardianId, [...(byGuardian.get(r.guardianId) ?? []), r.status])
  }
  let told = 0
  let notReached = 0
  // U2: a family counts as told only when a message of theirs is SENT,
  // DELIVERED or READ. UNKNOWN (nobody knows) and SIMULATED (nothing left
  // the school) do NOT count as told.
  const TOLD_STATUSES = new Set(["SENT", "DELIVERED", "READ"])
  for (const statuses of byGuardian.values()) {
    if (statuses.some((s) => TOLD_STATUSES.has(s))) told += 1
    else notReached += 1
  }
  const failed = rows.filter((r) => r.status === "FAILED").length
  return { told, notReached, failed }
}
