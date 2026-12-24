import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { isoDateTime } from "@/lib/validation"
import { eventAudienceWhere } from "@/lib/events"

const createSchema = z.object({
  title: z.string().trim().min(2).max(160),
  titleAr: z.string().trim().max(160).optional().or(z.literal("")),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  type: z.enum(["EXAM", "HOLIDAY", "MEETING", "ACTIVITY", "DEADLINE"]).default("ACTIVITY"),
  startAt: isoDateTime,
  endAt: z.string().optional().or(z.literal("")),
  location: z.string().trim().max(120).optional().or(z.literal("")),
  audience: z.enum(["ALL", "TEACHERS", "STUDENTS", "PARENTS"]).default("ALL"),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "calendar:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const upcomingOnly = url.searchParams.get("upcoming") === "1"

    const events = await db.event.findMany({
      where: { ...(upcomingOnly ? { startAt: { gte: new Date() } } : {}), ...eventAudienceWhere(g.session) },
      orderBy: { startAt: "asc" },
      take: 100,
    })
    return ok(events)
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "calendar:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return ok(null, 500)

    const event = await db.event.create({
      data: {
        schoolId: school.id,
        title: body.title,
        titleAr: body.titleAr || null,
        description: body.description || null,
        type: body.type,
        startAt: new Date(body.startAt),
        endAt: body.endAt ? new Date(body.endAt) : null,
        location: body.location || null,
        audience: body.audience,
      },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Event", entityId: event.id, ip: getClientIp(req) })
    return ok({ id: event.id }, 201)
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "calendar:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    if (!id) return ok(null, 422)

    await db.event.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "Event", entityId: id, ip: getClientIp(req) })
    return ok({ id })
  })
}
