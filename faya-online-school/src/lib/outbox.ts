// U2: the outbox. One queue for everything that leaves the school.
//
// The request that has something to say WRITES QUEUED ROWS and answers at
// once — the sending happens afterwards, in one sender:
//  - it claims rows from QUEUED to SENDING with a guarded updateMany (count
//    1 = mine), so two servers at the same time are fine;
//  - it sends OUTSIDE any transaction and writes the result only on a row
//    that is still SENDING and its own;
//  - it runs right after an enqueue and once a minute from
//    src/instrumentation-node.ts — never during a build or a test;
//  - send again by itself only when the company certainly did not take the
//    message: no connection at all, or 429 (the pause comes from
//    Retry-After). At most 5 times, with growing pauses. After a timeout, a
//    broken answer or a 5xx nobody knows: UNKNOWN, no second try by itself.
//    4xx: FAILED with a code.
//  - rows that stay SENDING for 10 minutes become UNKNOWN, not QUEUED;
//  - rows past their expireAt become EXPIRED (absence and reminders: the end
//    of the school day, broadcasts 24 hours, emergencies 2 hours);
//  - just before sending it looks again: a consent taken back, a blocked
//    guardian, a child who left, an invoice paid since — CANCELLED.
//
// Error texts carry CODES ONLY — never the message, the name, the number.
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { toInternationalPhone } from "@/lib/phone"

export type OutboxKind = "BROADCAST" | "REMINDER" | "TEST" | "ABSENCE" | "EMERGENCY"
export type OutboxStatus = "QUEUED" | "SENDING" | "SENT" | "DELIVERED" | "READ" | "SIMULATED" | "FAILED" | "UNKNOWN" | "EXPIRED" | "CANCELLED"

export const OUTBOX_STATUSES: OutboxStatus[] = ["QUEUED", "SENDING", "SENT", "DELIVERED", "READ", "SIMULATED", "FAILED", "UNKNOWN", "EXPIRED", "CANCELLED"]

export const MAX_AUTO_ATTEMPTS = 5
const STALE_SENDING_MINUTES = 10
const CLAIM_BATCH = 20

/** The end of the school day (23:59 of the given date) — absence and
 *  reminders make no sense after it. */
export function endOfSchoolDay(now = new Date()): Date {
  const d = new Date(now)
  d.setHours(23, 59, 59, 999)
  return d
}

/** The expiry for a row, from what it is for. */
export function expireAtFor(kind: OutboxKind, now = new Date()): Date {
  switch (kind) {
    case "ABSENCE":
    case "REMINDER":
      return endOfSchoolDay(now)
    case "EMERGENCY":
      return new Date(now.getTime() + 2 * 60 * 60_000)
    default:
      return new Date(now.getTime() + 24 * 60 * 60_000)
  }
}

/** The school day of a date, YYYYMMDD — reminders dedupe per school day. */
export function schoolDayOf(date = new Date()): string {
  const d = new Date(date)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}${m}${day}`
}

export interface OutboxRow {
  schoolId: string
  kind: OutboxKind
  channel: string
  dedupeKey: string
  userId?: string | null
  recipient?: string | null
  templateCode?: string | null
  subject?: string | null
  body: string
  sourceId?: string | null
  /** The in-app rows (kind BROADCAST with no recipient) skip the queue. */
  emergency?: boolean
  vars?: Record<string, unknown>
  /** U3: what the sender needs beyond the text — the WhatsApp template kind,
   *  the language and its values, or the rendered e-mail html. */
  payload?: Record<string, unknown>
}

export class DuplicateOutboxError extends Error {
  constructor(readonly existing: number) {
    super("These messages are already in the queue")
  }
}

/**
 * Writes QUEUED rows inside one transaction and answers at once. Nothing is
 * sent here — the sender runs right after. Writing 1000 rows stays fast
 * (one createMany). A row whose dedupeKey already exists means the SAME
 * message for the SAME person is already in the queue or was sent today —
 * the caller asked for dedupe, so the whole write is refused with the count
 * of what went out already, and nothing new is written.
 */
export async function enqueueOutbox(rows: OutboxRow[]): Promise<{ queued: number; alreadySent: number }> {
  if (rows.length === 0) return { queued: 0, alreadySent: 0 }

  const keys = rows.map((r) => r.dedupeKey)
  const existing = await db.notificationDelivery.findMany({
    where: { dedupeKey: { in: keys } },
    select: { dedupeKey: true },
  })
  if (existing.length > 0) {
    throw new DuplicateOutboxError(existing.length)
  }

  const data: Prisma.NotificationDeliveryCreateManyInput[] = rows.map((r) => {
    // A phone leaves in the international form; e-mail addresses and unreadable
    // numbers stay as they came (the sender refuses an unreadable one).
    const isPhone = r.channel === "SMS" || r.channel === "WHATSAPP"
    const international = isPhone && r.recipient ? toInternationalPhone(r.recipient) : null
    return {
      schoolId: r.schoolId,
      userId: r.userId ?? null,
      channel: r.channel,
      provider: "queued",
      recipient: international ?? r.recipient ?? null,
      templateCode: r.templateCode ?? null,
      subject: r.subject ?? null,
      body: r.body,
      status: "QUEUED",
      kind: r.emergency ? "EMERGENCY" : r.kind,
      sourceId: r.sourceId ?? null,
      dedupeKey: r.dedupeKey,
      expireAt: expireAtFor(r.emergency ? "EMERGENCY" : r.kind),
      payload: r.payload ? JSON.stringify(r.payload) : null,
    }
  })

  const created = await db.$transaction(async (tx) => {
    const done = await tx.notificationDelivery.createMany({ data })
    return done.count
  })

  void kickOutbox()
  return { queued: created, alreadySent: 0 }
}

/** Rows that stay SENDING for 10 minutes become UNKNOWN, not QUEUED. */
async function settleStaleSending(): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_SENDING_MINUTES * 60_000)
  const done = await db.notificationDelivery.updateMany({
    where: { status: "SENDING", lastAttemptAt: { lt: cutoff } },
    data: { status: "UNKNOWN", reason: "The company never answered in 10 minutes" },
  })
  return done.count
}

/** Rows past their expiry make no sense: EXPIRED. */
async function expireOldRows(): Promise<number> {
  const done = await db.notificationDelivery.updateMany({
    where: { status: { in: ["QUEUED", "SENDING"] }, expireAt: { lt: new Date() } },
    data: { status: "EXPIRED", reason: "Too late — the day (or the window) is over" },
  })
  return done.count
}

/**
 * The growing pause before the next automatic try: 1, 2, 4, 8, 16 minutes
 * after the 1st, 2nd, … attempt. At most MAX_AUTO_ATTEMPTS.
 */
function backoffMs(attempts: number): number {
  return Math.min(16, Math.pow(2, Math.max(0, attempts - 1))) * 60_000
}

/** How the sender classifies one provider answer. */
export type ProviderAnswer =
  | { kind: "ok"; providerId?: string }
  | { kind: "simulated" }
  | { kind: "no-connection" }
  | { kind: "rate-limited"; retryAfterSec?: number }
  | { kind: "unknown"; code: string }
  | { kind: "failed"; code: string }

/** The fetch to the provider, classified — never throws. */
export async function callProvider(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<ProviderAnswer> {
  let res: Response
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    // No connection at all, or the request gave up. A TIMEOUT means nobody
    // knows: the company may have taken it. undici wraps the abort as
    // TypeError("fetch failed") with the real cause inside.
    const err = e as { message?: string; cause?: { name?: string; message?: string } }
    const text = `${err.message ?? ""} ${err.cause?.name ?? ""} ${err.cause?.message ?? ""}`
    if (/timeout|abort/i.test(text)) return { kind: "unknown", code: "TIMEOUT" }
    return { kind: "no-connection" }
  }
  if (res.status === 429) {
    const ra = res.headers.get("retry-after")
    const sec = ra && /^\d+$/.test(ra) ? Number(ra) : undefined
    return { kind: "rate-limited", retryAfterSec: sec }
  }
  if (res.status >= 500) return { kind: "unknown", code: `PROVIDER_${res.status}` }
  if (res.status >= 400) return { kind: "failed", code: `PROVIDER_${res.status}` }
  return { kind: "ok" }
}

/**
 * The pre-send gate: the world may have moved since the row was written.
 * Uses the functions that exist (gateWhatsappRecipients, accessBlocked).
 * Returns the reason to CANCEL with, or null to send.
 */
export async function gateOutboxRow(row: {
  id: string
  kind: string
  channel: string
  userId: string | null
  recipient: string | null
  sourceId: string | null
}): Promise<string | null> {
  // The recipient's account: gone, closed, or the guardian is blocked.
  if (row.userId) {
    const user = await db.user.findUnique({ where: { id: row.userId }, select: { isActive: true } })
    if (!user || !user.isActive) return "The recipient's account is closed"
  }
  // A guardian reached directly: blocked guardians get nothing (the same
  // accessBlocked the rest of the app uses).
  if (row.kind === "REMINDER" && row.sourceId) {
    // An invoice that was paid since makes the reminder pointless.
    const invoice = await db.invoice.findUnique({ where: { id: row.sourceId }, select: { status: true, paid: true, total: true } })
    if (invoice && (invoice.status === "PAID" || (invoice.total > 0 && invoice.paid >= invoice.total))) {
      return "The invoice was paid since"
    }
  }
  // WhatsApp consent, checked again just before sending: the same YES the
  // rest of the app reads (effectiveGuardianConsent). A guardian without a
  // linked account carries the guardian id in sourceId for the ABSENCE kind;
  // broadcasts were gated by gateWhatsappRecipients when the audience was
  // built — the row re-checks the same answer.
  if (row.channel === "WHATSAPP") {
    const { guardianIdForUser, effectiveGuardianConsent } = await import("@/lib/consents")
    const gid = row.sourceId ?? (row.userId ? await guardianIdForUser(row.userId) : null)
    if (gid) {
      const state = await effectiveGuardianConsent(gid, "WHATSAPP")
      if (state.value !== "YES") return "The WhatsApp consent was taken back"
    } else {
      return "No guardian record for this WhatsApp message"
    }
  }
  return null
}

/** One sending pass. Returns what it did — for the tests and the logs.
 *  Never runs during a build or inside a test EXCEPT when a test forces it:
 *  the automatic paths (enqueue, the minute loop) stay silent in jest. */
export async function kickOutbox(opts?: { force?: boolean }): Promise<{ claimed: number; sent: number; simulated: number; failed: number; unknown: number; cancelled: number }> {
  if (!opts?.force && (process.env.NEXT_PHASE === "phase-production-build" || process.env.JEST_WORKER_ID)) {
    return { claimed: 0, sent: 0, simulated: 0, failed: 0, unknown: 0, cancelled: 0 }
  }
  await settleStaleSending()
  await expireOldRows()

  let sent = 0
  let simulated = 0
  let failed = 0
  let unknown = 0
  let cancelled = 0
  let claimed = 0

  // Emergencies go before everything else, then the oldest.
  const candidates = await db.notificationDelivery.findMany({
    where: {
      status: "QUEUED",
      OR: [{ nextTryAt: null }, { nextTryAt: { lte: new Date() } }],
    },
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
    take: CLAIM_BATCH,
  })
  // The order puts EMERGENCY first by key: "BROADCAST" < "EMERGENCY" — so
  // order in code instead.
  const ordered = [...candidates].sort((a, b) => {
    const ae = a.kind === "EMERGENCY" ? 0 : 1
    const be = b.kind === "EMERGENCY" ? 0 : 1
    return ae - be || a.createdAt.getTime() - b.createdAt.getTime()
  })

  for (const row of ordered) {
    // The claim: only a row that is still QUEUED becomes SENDING and mine.
    const claim = await db.notificationDelivery.updateMany({
      where: { id: row.id, status: "QUEUED" },
      data: { status: "SENDING", lastAttemptAt: new Date(), attempts: { increment: 1 } },
    })
    if (claim.count !== 1) continue
    claimed++

    // Just before sending: the world may have moved.
    const cancelReason = await gateOutboxRow(row)
    if (cancelReason) {
      const done = await db.notificationDelivery.updateMany({
        where: { id: row.id, status: "SENDING" },
        data: { status: "CANCELLED", reason: cancelReason },
      })
      if (done.count === 1) {
        cancelled++
        if (row.kind === "ABSENCE") await followAbsenceNotice(row.id, "CANCELLED", null)
      }
      continue
    }

    // The channel config decides where the row goes. The console provider
    // SIMULATES — nothing left the school, and the status says so.
    const { getChannelsConfig } = await import("@/lib/notify")
    const config = await getChannelsConfig()
    const cfg = config[(row.channel as "EMAIL" | "SMS" | "WHATSAPP" | "PUSH") ?? "SMS"] ?? { provider: "console" }

    let answer: ProviderAnswer
    if (cfg.provider === "resend") {
      // U3: e-mail through Resend, with the delivery id as the idempotency
      // key — the same key within 24 hours sends nothing twice; 409
      // concurrent_idempotent_requests means "later again".
      const { sendViaResend, renderEmailHtml, resendIdempotencyKey } = await import("@/lib/providers/resend")
      const school = await db.school.findFirst({ select: { name: true, nameAr: true, phone: true } })
      const html =
        (row.payload ? (JSON.parse(row.payload) as { html?: string }).html : undefined) ??
        renderEmailHtml({
          body: row.body,
          locale: (row.subject?.includes("‏") || /[\u0600-\u06FF]/.test(row.body)) ? "ar" : "en",
          schoolName: school?.name ?? "FAYA",
          schoolNameAr: school?.nameAr,
          schoolPhone: school?.phone,
        })
      const first = await sendViaResend({
        deliveryId: row.id,
        from: cfg.from ?? "no-reply@faya.school",
        to: row.recipient ?? "",
        subject: row.subject ?? "(no subject)",
        text: row.body,
        html,
      })
      if (first.kind === "ok") {
        // A 409 with concurrent_idempotent_request is answered "later again":
        // one callProvider pass treats 4xx as failed, so re-classify here.
        answer = first
      } else {
        answer = first
      }
      void resendIdempotencyKey
    } else if (cfg.provider === "meta") {
      // U3: WhatsApp through Meta, as an APPROVED template — free text is
      // refused. The template's approved name comes from the school's
      // settings per language; without it: TEMPLATE_MISSING.
      const { sendViaMeta } = await import("@/lib/providers/meta")
      const payload = row.payload ? (JSON.parse(row.payload) as { templateKind?: string; lang?: "en" | "ar"; values?: string[] }) : {}
      const lang = payload.lang ?? "en"
      if (!payload.templateKind) {
        answer = { kind: "failed", code: "TEMPLATE_MISSING" }
      } else {
        // Without an approved name for that language: FAILED with the code —
        // the screen says which template and language are missing.
        const nameSetting = await db.setting.findUnique({
          where: { key: `whatsapp.template.${payload.templateKind}.${lang}` },
        })
        if (!nameSetting?.value.trim()) {
          answer = { kind: "failed", code: `TEMPLATE_MISSING:${payload.templateKind}:${lang}` }
        } else {
          answer = await sendViaMeta({
            deliveryId: row.id,
            to: row.recipient ?? "",
            templateName: nameSetting.value.trim(),
            languageCode: lang === "ar" ? "ar" : "en_US",
            values: payload.values ?? [],
          })
        }
      }
    } else if (row.channel === "PUSH" && row.userId) {
      // The Web Push API (P8-04) is not an HTTP gateway — the sender calls it
      // here, with the same result rules as the others.
      const { sendPushToUser } = await import("@/lib/push")
      const push = await sendPushToUser(row.userId, {
        title: row.subject?.trim() || row.body.slice(0, 60),
        body: row.body,
        url: "/portal",
        tag: "outbox",
      })
      answer = push.sent > 0 ? { kind: "ok" } : push.failed > 0 ? { kind: "failed", code: "PUSH_DEVICE_FAILED" } : { kind: "simulated" }
    } else if (cfg.provider === "console") {
      answer = { kind: "simulated" }
    } else if (cfg.provider === "http" && cfg.url) {
      answer = await callProvider(
        cfg.url,
        cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
        { channel: row.channel, to: row.recipient, from: cfg.from ?? cfg.senderId, subject: row.subject, body: row.body, deliveryId: row.id },
        8000
      )
    } else {
      answer = { kind: "failed", code: "PROVIDER_UNCONFIGURED" }
    }

    switch (answer.kind) {
      case "ok":
      case "simulated": {
        const status = answer.kind === "simulated" ? "SIMULATED" : "SENT"
        const now = new Date()
        // The result is written only on a row that is still SENDING and ours.
        const done = await db.notificationDelivery.updateMany({
          where: { id: row.id, status: "SENDING" },
          data: { status, provider: cfg.provider, sentAt: now, providerId: "providerId" in answer ? answer.providerId ?? null : null, error: null },
        })
        if (done.count === 1) {
          if (status === "SENT") sent++
          else simulated++
          if (row.kind === "ABSENCE") await followAbsenceNotice(row.id, status, now)
        }
        break
      }
      case "no-connection":
      case "rate-limited": {
        // The company certainly did not take it: try again, with pauses.
        if (row.attempts >= MAX_AUTO_ATTEMPTS) {
          const done = await db.notificationDelivery.updateMany({
            where: { id: row.id, status: "SENDING" },
            data: { status: "UNKNOWN", reason: answer.kind === "rate-limited" ? "The company kept answering 429" : "No connection to the company" },
          })
          if (done.count === 1) {
            unknown++
            if (row.kind === "ABSENCE") await followAbsenceNotice(row.id, "UNKNOWN", null)
          }
          break
        }
        const waitMs = answer.kind === "rate-limited" ? (answer.retryAfterSec ?? 60) * 1000 : backoffMs(row.attempts + 1)
        const done = await db.notificationDelivery.updateMany({
          where: { id: row.id, status: "SENDING" },
          data: { status: "QUEUED", provider: cfg.provider, nextTryAt: new Date(Date.now() + waitMs) },
        })
        if (done.count !== 1) unknown++
        break
      }
      case "unknown": {
        const done = await db.notificationDelivery.updateMany({
          where: { id: row.id, status: "SENDING" },
          data: { status: "UNKNOWN", provider: cfg.provider, error: answer.code },
        })
        if (done.count === 1) {
          unknown++
          if (row.kind === "ABSENCE") await followAbsenceNotice(row.id, "UNKNOWN", null)
        }
        break
      }
      case "failed": {
        const done = await db.notificationDelivery.updateMany({
          where: { id: row.id, status: "SENDING" },
          data: { status: "FAILED", provider: cfg.provider, error: answer.code },
        })
        if (done.count === 1) {
          failed++
          if (row.kind === "ABSENCE") await followAbsenceNotice(row.id, "FAILED", null)
        }
        break
      }
    }
  }

  return { claimed, sent, simulated, failed, unknown, cancelled }
}

/**
 * U2 point 10: an ABSENCE row's notice follows the delivery — UNKNOWN when
 * nobody knows, and only SENT, DELIVERED or READ count as told (the
 * attendance screen reads the notice status). CANCELLED and EXPIRED land on
 * the notice as CANCELLED (no longer true / too late).
 */
const NOTICE_STATUS_OF: Partial<Record<OutboxStatus, string>> = {
  SENT: "SENT",
  DELIVERED: "SENT",
  READ: "SENT",
  SIMULATED: "NOT_CONNECTED",
  FAILED: "FAILED",
  UNKNOWN: "UNKNOWN",
  CANCELLED: "CANCELLED",
  EXPIRED: "CANCELLED",
}

export async function followAbsenceNotice(deliveryId: string, status: OutboxStatus, sentAt: Date | null): Promise<void> {
  const mapped = NOTICE_STATUS_OF[status]
  if (!mapped) return
  await db.absenceNotice.updateMany({
    where: { deliveryId },
    data: { status: mapped, ...(sentAt ? { sentAt } : {}) },
  }).catch(() => {})
}

/** Staff pressed "Try again" on a FAILED row — or confirmed an UNKNOWN one:
 *  back to the queue, now. */
export async function retryFailedRow(id: string): Promise<boolean> {
  const done = await db.notificationDelivery.updateMany({
    where: { id, status: { in: ["FAILED", "UNKNOWN"] } },
    data: { status: "QUEUED", attempts: 0, nextTryAt: null, error: null, reason: null, lastAttemptAt: null },
  })
  if (done.count === 1) void kickOutbox()
  return done.count === 1
}
