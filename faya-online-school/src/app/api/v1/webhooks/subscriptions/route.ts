import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { WEBHOOK_EVENTS, newWebhookSecret } from "@/lib/webhooks"

const KNOWN_EVENTS: readonly string[] = WEBHOOK_EVENTS

/** Empty list = every event; ["*"] = every event; otherwise a catalog subset. */
const eventsSchema = z
  .array(z.string())
  .refine(
    (events) =>
      events.length === 0 ||
      (events.length === 1 && events[0] === "*") ||
      events.every((e) => KNOWN_EVENTS.includes(e)),
    { message: "events must be a subset of the catalog or exactly [\"*\"]" },
  )

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  url: z.string().trim().url().refine((u) => u.startsWith("https://"), { message: "URL must use https://" }),
  events: eventsSchema.default([]),
  isActive: z.boolean().default(true),
})

/** GET /api/v1/webhooks/subscriptions — list with masked secrets + delivery counts. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "webhooks:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return ok({ items: [] })

    const rows = await db.webhookSubscription.findMany({
      where: { schoolId: school.id },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { _count: { select: { deliveries: true } } },
    })

    return ok({
      items: rows.map((s) => ({
        id: s.id,
        name: s.name,
        url: s.url,
        secret: `${s.secret.slice(0, 8)}…`,
        events: s.events,
        isActive: s.isActive,
        createdAt: s.createdAt,
        deliveryCount: s._count.deliveries,
      })),
    })
  })
}

/** POST /api/v1/webhooks/subscriptions — register a signed endpoint (https only). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "webhooks:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const events = body.events.length === 0 ? ["*"] : body.events

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const secret = newWebhookSecret()
    const sub = await db.webhookSubscription.create({
      data: {
        schoolId: school.id,
        name: body.name,
        url: body.url,
        secret,
        events: JSON.stringify(events),
        isActive: body.isActive,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "WebhookSubscription",
      entityId: sub.id,
      meta: { name: body.name, url: body.url, events },
      ip: getClientIp(req),
    })

    // The full secret is returned exactly once, at creation time.
    return ok({ id: sub.id, secret }, 201)
  })
}
