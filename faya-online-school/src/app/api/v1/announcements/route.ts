import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { ANNOUNCEMENT_AUDIENCES, listAllAnnouncements, listVisibleAnnouncements } from "@/lib/announcements"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPermission } from "@/lib/rbac"
import { emitWebhook } from "@/lib/webhooks"

const createSchema = z.object({
  title: z.string().trim().min(2).max(160),
  titleAr: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(4000),
  bodyAr: z.string().trim().min(2).max(4000),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES).default("ALL"),
  pinned: z.boolean().default(false),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "announcements:read")
    if (isGuardFailure(g)) return g.response

    // The people who manage announcements also see the ones not published yet.
    const items = hasPermission(g.session.perms, "announcements:manage")
      ? await listAllAnnouncements(100)
      : await listVisibleAnnouncements(g.session, 100)
    return ok(items)
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "announcements:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return ok(null, 500)

    const announcement = await db.announcement.create({
      data: {
        schoolId: school.id,
        ...body,
        createdById: g.session.sub,
        publishAt: new Date(),
      },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Announcement", entityId: announcement.id, meta: { audience: body.audience }, ip: getClientIp(req) })
    await emitWebhook(school.id, "announcement.created", { id: announcement.id, title: announcement.title, audience: body.audience })
    return ok({ id: announcement.id }, 201)
  })
}

const updateSchema = z.object({
  id: z.string(),
  title: z.string().trim().min(2).max(160).optional(),
  titleAr: z.string().trim().min(2).max(160).optional(),
  body: z.string().trim().min(2).max(4000).optional(),
  bodyAr: z.string().trim().min(2).max(4000).optional(),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES).optional(),
  pinned: z.boolean().optional(),
})

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "announcements:manage")
    if (isGuardFailure(g)) return g.response
    const body = updateSchema.parse(await req.json())
    const { id, ...rest } = body
    const data: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) data[k] = v
    await db.announcement.update({ where: { id }, data })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Announcement", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "announcements:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return ok(null, 422)

    await db.announcement.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "Announcement", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}
