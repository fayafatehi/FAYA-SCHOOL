import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { WEBHOOK_EVENTS, newWebhookSecret } from "@/lib/webhooks"

const KNOWN_EVENTS: readonly string[] = WEBHOOK_EVENTS

const eventsSchema = z
  .array(z.string())
  .refine(
    (events) =>
      events.length === 0 ||
      (events.length === 1 && events[0] === "*") ||
      events.every((e) => KNOWN_EVENTS.includes(e)),
    { message: "events must be a subset of the catalog or exactly [\"*\"]" },
  )

const patchSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  url: z.string().trim().url().refine((u) => u.startsWith("https://"), { message: "URL must use https://" }).optional(),
  events: eventsSchema.optional(),
  isActive: z.boolean().optional(),
  regenerateSecret: z.boolean().optional(),
})

/** PATCH /api/v1/webhooks/subscriptions/[id] — update / rotate the signing secret. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "webhooks:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const sub = await db.webhookSubscription.findUnique({ where: { id } })
    if (!sub) return fail("NOT_FOUND", "Subscription not found", 404)

    const body = patchSchema.parse(await req.json())
    const secret = body.regenerateSecret ? newWebhookSecret() : undefined

    const updated = await db.webhookSubscription.update({
      where: { id },
      data: {
        name: body.name ?? undefined,
        url: body.url ?? undefined,
        events: body.events !== undefined ? JSON.stringify(body.events.length === 0 ? ["*"] : body.events) : undefined,
        isActive: body.isActive ?? undefined,
        secret,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "WebhookSubscription",
      entityId: id,
      meta: { fields: Object.keys(body), secretRegenerated: !!body.regenerateSecret },
      ip: getClientIp(req),
    })

    // A rotated secret is returned once, in plaintext, to the caller.
    return ok({ id: updated.id, ...(secret ? { secret } : {}) })
  })
}

/** DELETE /api/v1/webhooks/subscriptions/[id] — deliveries cascade. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "webhooks:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const sub = await db.webhookSubscription.findUnique({ where: { id } })
    if (!sub) return fail("NOT_FOUND", "Subscription not found", 404)

    await db.webhookSubscription.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "WebhookSubscription",
      entityId: id,
      meta: { name: sub.name },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
