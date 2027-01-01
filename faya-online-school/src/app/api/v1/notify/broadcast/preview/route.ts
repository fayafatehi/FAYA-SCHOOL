import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import {
  audienceLocaleFallback,
  contactForChannel,
  pickRecipientLocale,
  type Audience,
  type BroadcastChannel,
  type BroadcastRecipient,
} from "@/lib/notify-audience"
import { gateWhatsappRecipients } from "@/lib/consents"

// Same contract as the broadcast endpoint, but nothing is sent: a dry run that
// reports how many recipients each selected channel would reach. The recipient
// resolution is intentionally duplicated from ../route.ts (route files may not
// export helpers — mirrors how courses/lessons duplicate their viewer helpers).

const previewSchema = z
  .object({
    audience: z.enum(["ALL_STAFF", "ALL_PARENTS", "ALL_STUDENTS", "CLASS"]),
    classRoomId: z.string().min(1).optional(),
    subject: z.string().trim().max(150).optional(),
    messageEn: z.string().trim().min(3).max(4000),
    messageAr: z.string().trim().min(3).max(4000),
    channels: z.array(z.enum(["IN_APP", "EMAIL", "SMS", "WHATSAPP", "PUSH"])).min(1),
    emergency: z.boolean().default(false),
  })
  .refine((b) => b.audience !== "CLASS" || !!b.classRoomId, { message: "classRoomId is required for the CLASS audience" })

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

/** POST /api/v1/notify/broadcast/preview — dry-run audience counts, sends nothing (notify:send). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response

    const body = previewSchema.parse(await req.json())
    const channels = [...new Set(body.channels)] as BroadcastChannel[]

    if (body.audience === "CLASS") {
      const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId! } })
      if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)
    }

    const recipients = await resolveRecipients(body.audience, body.classRoomId)

    // K2: the WHATSAPP preview says how many are left out and why — only
    // guardians who said yes are counted for that channel.
    const whatsappLeftOut = { NO_CONSENT: 0, NO_PHONE: 0 }
    let whatsappCount = 0
    if (channels.includes("WHATSAPP")) {
      const gate = await gateWhatsappRecipients(recipients)
      whatsappCount = gate.allowed.length
      for (const e of gate.excluded) whatsappLeftOut[e.reason] += 1
    }

    const perChannel: Record<string, number> = {}
    for (const channel of channels) {
      perChannel[channel] = channel === "WHATSAPP" ? whatsappCount : recipients.filter((r) => !!contactForChannel(r, channel)).length
    }

    return ok({
      total: recipients.length,
      sample: recipients.slice(0, 5).map((r) => ({
        name: r.name,
        channelContacts: {
          IN_APP: !!r.userId,
          EMAIL: !!r.email,
          SMS: !!r.phone,
          WHATSAPP: !!r.phone,
          PUSH: !!r.userId,
        },
      })),
      perChannel,
      whatsappLeftOut,
    })
  })
}
