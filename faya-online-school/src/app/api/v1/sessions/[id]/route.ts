import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { SESSION_PROVIDERS, SESSION_STATUSES, safeJoinUrl } from "@/lib/live"
import { canManageLiveClass } from "@/lib/live-access"

const patchSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  titleAr: z.string().trim().max(120).nullable().optional(),
  provider: z.enum(SESSION_PROVIDERS).optional(),
  joinUrl: z.string().url().nullable().optional(),
  scheduledAt: z.coerce.date().optional(),
  durationMin: z.number().int().min(15).max(240).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  status: z.enum(SESSION_STATUSES).optional(),
})

/** PATCH /api/v1/sessions/[id] — update a live session (live:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "live:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const session = await db.liveSession.findUnique({ where: { id }, include: { course: { select: { teacherId: true } } } })
    if (!session) return fail("NOT_FOUND", "Session not found", 404)
    if (!(await canManageLiveClass(g.session, session.course))) {
      return fail("FORBIDDEN", "Only the course's teacher or an administrator can do this", 403)
    }

    const body = patchSchema.parse(await req.json())

    // Validate the effective (post-update) provider/joinUrl pair: non-Jitsi
    // providers must always carry an explicit URL; an empty or guessable
    // Jitsi link gets a new random room.
    const provider = body.provider ?? session.provider
    const joinUrl = body.joinUrl !== undefined ? body.joinUrl || null : session.joinUrl
    const effectiveJoinUrl = safeJoinUrl(provider, joinUrl)
    if (!effectiveJoinUrl) {
      return fail("VALIDATION_ERROR", "joinUrl is required for this provider", 422)
    }

    const updated = await db.liveSession.update({
      where: { id },
      data: {
        title: body.title ?? undefined,
        titleAr: body.titleAr !== undefined ? body.titleAr || null : undefined,
        provider: body.provider ?? undefined,
        joinUrl: effectiveJoinUrl,
        scheduledAt: body.scheduledAt ?? undefined,
        durationMin: body.durationMin ?? undefined,
        notes: body.notes !== undefined ? body.notes || null : undefined,
        status: body.status ?? undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "LiveSession",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/sessions/[id] — remove a live session (live:manage). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "live:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const session = await db.liveSession.findUnique({ where: { id }, include: { course: { select: { teacherId: true } } } })
    if (!session) return fail("NOT_FOUND", "Session not found", 404)
    if (!(await canManageLiveClass(g.session, session.course))) {
      return fail("FORBIDDEN", "Only the course's teacher or an administrator can do this", 403)
    }

    await db.liveSession.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "LiveSession",
      entityId: id,
      meta: { title: session.title },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
