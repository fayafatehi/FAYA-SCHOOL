import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { sendInApp } from "@/lib/notify"
import { enqueueOutbox, DuplicateOutboxError, type OutboxRow } from "@/lib/outbox"
import { cleanTemplateValue } from "@/lib/whatsapp-templates"
import {
  audienceLocaleFallback,
  contactForChannel,
  pickRecipientLocale,
  type Audience,
  type BroadcastRecipient,
} from "@/lib/notify-audience"
import { gateWhatsappRecipients } from "@/lib/consents"

const broadcastSchema = z
  .object({
    // U2: the screen makes this ONCE per message — the dedupe key rides on
    // it, so a double press cannot send anything twice.
    messageId: z.string().trim().min(6).max(64),
    audience: z.enum(["ALL_STAFF", "ALL_PARENTS", "ALL_STUDENTS", "CLASS"]),
    classRoomId: z.string().min(1).optional(),
    subject: z.string().trim().max(150).optional(),
    messageEn: z.string().trim().min(3).max(4000),
    messageAr: z.string().trim().min(3).max(4000),
    channels: z.array(z.enum(["IN_APP", "EMAIL", "SMS", "WHATSAPP", "PUSH"])).min(1),
    emergency: z.boolean().default(false),
  })
  .refine((b) => b.audience !== "CLASS" || !!b.classRoomId, { message: "classRoomId is required for the CLASS audience" })

/**
 * Resolve broadcast recipients into normalized contacts.
 * Staff keep their Employee phone/email with the linked User as fallback;
 * parents read from Guardian (phone is required there); students only reach
 * external channels through their linked User account.
 */
async function resolveRecipients(audience: Audience, classRoomId?: string): Promise<BroadcastRecipient[]> {
  const userSelect = { id: true, locale: true, email: true, phone: true } as const

  if (audience === "ALL_STAFF") {
    const employees = await db.employee.findMany({
      where: { status: "ACTIVE" },
      include: { user: { select: userSelect } },
    })
    return employees.map((e) => ({
      userId: e.user?.id ?? null,
      name: e.fullName,
      nameAr: e.fullNameAr,
      email: e.email ?? e.user?.email ?? null,
      phone: e.phone ?? e.user?.phone ?? null,
      locale: pickRecipientLocale(e.user?.locale, audienceLocaleFallback(audience)),
    }))
  }

  if (audience === "ALL_PARENTS") {
    // S2: a guardian whose every child is blocked does not receive hand-sent
    // mail to all parents — their only way of being a parent here is the
    // blocked child. A guardian with any unblocked child stays in the list.
    const guardians = await db.guardian.findMany({
      where: { OR: [{ students: { none: {} } }, { students: { some: { accessBlocked: false } } }] },
      include: { user: { select: userSelect } },
    })
    return guardians.map((g) => ({
      userId: g.user?.id ?? null,
      guardianId: g.id,
      name: g.fullName,
      nameAr: g.fullNameAr,
      email: g.email ?? g.user?.email ?? null,
      phone: g.phone ?? g.user?.phone ?? null,
      locale: pickRecipientLocale(g.user?.locale, audienceLocaleFallback(audience)),
    }))
  }

  // Students: school-wide, or scoped to one class room for the CLASS audience.
  const where: Prisma.StudentWhereInput =
    audience === "CLASS" ? { currentClassRoomId: classRoomId, status: "ACTIVE" } : { status: "ACTIVE" }
  const students = await db.student.findMany({ where, include: { user: { select: userSelect } } })
  return students.map((s) => ({
    userId: s.user?.id ?? null,
    name: s.fullName,
    nameAr: s.fullNameAr,
    email: s.user?.email ?? null,
    phone: s.user?.phone ?? null,
    locale: pickRecipientLocale(s.user?.locale, audienceLocaleFallback(audience)),
  }))
}

/** POST /api/v1/notify/broadcast — send a bilingual broadcast to an audience (notify:send). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response

    const body = broadcastSchema.parse(await req.json())
    const channels = [...new Set(body.channels)]

    if (body.audience === "CLASS") {
      const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId! } })
      if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)
    }

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)
    void school

    const recipients = await resolveRecipients(body.audience, body.classRoomId)
    const rows: OutboxRow[] = []

    // In-app: one localized notification per linked user (the topbar bell feed).
    let inApp = 0
    if (channels.includes("IN_APP")) {
      const userIds = recipients.map((r) => r.userId).filter((v): v is string => !!v)
      inApp = await sendInApp({
        userIds,
        title: body.subject?.trim() || body.messageEn.slice(0, 40),
        titleAr: body.subject?.trim() || body.messageAr.slice(0, 40),
        body: body.messageEn,
        bodyAr: body.messageAr,
        type: body.emergency ? "EMERGENCY" : "ANNOUNCEMENT",
      })
    }

    // External channels: one delivery row per recipient per channel.
    // Body locale per recipient: linked User.locale wins, else Arabic for
    // parents / English for staff and students (see pickRecipientLocale).
    // Recipients without a usable contact for the channel are skipped, not fatal.
    let skipped = 0
    const whatsappLeftOut = { NO_CONSENT: 0, NO_PHONE: 0 }
    for (const channel of channels) {
      if (channel === "IN_APP") continue

      // PUSH goes through the Web Push API (P8-04): one real browser
      // notification per linked user plus a QUEUED row the sender records.
      if (channel === "PUSH") {
        const pushRows: OutboxRow[] = []
        for (const recipient of recipients) {
          if (!recipient.userId) {
            skipped++
            continue
          }
          pushRows.push({
            schoolId: school.id,
            kind: body.emergency ? "EMERGENCY" : "BROADCAST",
            channel: "PUSH",
            dedupeKey: `BROADCAST:${body.messageId}:${recipient.userId}:PUSH`,
            userId: recipient.userId,
            subject: body.subject?.trim() || null,
            body: recipient.locale === "ar" ? body.messageAr : body.messageEn,
            emergency: body.emergency,
          })
        }
        rows.push(...pushRows)
        continue
      }

      // K2: WHATSAPP goes only to guardians who said yes (not answered
      // counts as no) — the one gate every WhatsApp sender shares.
      let channelRecipients = recipients
      if (channel === "WHATSAPP") {
        const gate = await gateWhatsappRecipients(recipients)
        channelRecipients = gate.allowed
        for (const e of gate.excluded) whatsappLeftOut[e.reason] += 1
        skipped += gate.excluded.length
      }

      for (const recipient of channelRecipients) {
        const contact = contactForChannel(recipient, channel)
        if (!contact) {
          skipped++
          continue
        }
        rows.push({
          schoolId: school.id,
          kind: body.emergency ? "EMERGENCY" : "BROADCAST",
          channel,
          dedupeKey: `BROADCAST:${body.messageId}:${recipient.userId ?? contact}:${channel}`,
          recipient: contact,
          userId: recipient.userId,
          // U2: the guardian behind the recipient — the pre-send gate
          // re-checks their WhatsApp consent just before sending.
          sourceId: (recipient as { guardianId?: string }).guardianId ?? null,
          subject: body.subject?.trim() || null,
          body: recipient.locale === "ar" ? body.messageAr : body.messageEn,
          emergency: body.emergency,
          // U3: over Meta the broadcast goes as the GENERAL template — the
          // preview shows exactly what arrives (the recipient's name and the
          // school phone; no class, no amounts, no reasons).
          payload: channel === "WHATSAPP"
            ? {
                templateKind: "GENERAL",
                lang: recipient.locale,
                values: [
                  cleanTemplateValue(recipient.name),
                  cleanTemplateValue(school.phone ?? ""),
                ],
              }
            : undefined,
        })
      }
    }

    // U2: one transaction of QUEUED rows, answered at once. A second press
    // of the same message is refused by the dedupe keys — nothing twice.
    let queued = 0
    let already = 0
    try {
      const enq = await enqueueOutbox(rows)
      queued = enq.queued
    } catch (e) {
      if (e instanceof DuplicateOutboxError) {
        already = e.existing
        queued = 0
      } else {
        throw e
      }
    }

    await logAudit({
      userId: g.session.sub,
      action: body.emergency ? "EMERGENCY_BROADCAST" : "CREATE",
      entity: "Broadcast",
      meta: {
        audience: body.audience,
        channels,
        recipients: recipients.length,
        emergency: body.emergency,
        classRoomId: body.classRoomId ?? null,
      },
      ip: getClientIp(req),
    })

    return ok({ inApp, deliveries: queued, alreadySent: already, skipped, total: recipients.length, whatsappLeftOut }, 201)
  })
}
