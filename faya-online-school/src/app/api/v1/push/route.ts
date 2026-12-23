// Web push subscription management for the signed-in user (P8-04).
// The browser client GETs the VAPID public key, then POSTs the PushManager
// subscription; DELETE removes one of the user's own subscriptions.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const subscribeSchema = z.object({
  endpoint: z.string().min(1).max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
  userAgent: z.string().max(500).optional(),
})

/** GET /api/v1/push — VAPID public key + subscription state (dashboard:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const count = await db.pushSubscription.count({ where: { userId: g.session.sub } })

    return ok({
      vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
      subscribed: count > 0,
      count,
    })
  })
}

/** POST /api/v1/push — upsert the browser subscription for the current user. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const body = subscribeSchema.parse(await req.json())

    // Upsert by endpoint; an endpoint re-registered by another account moves
    // to the current user (one browser = one active subscription owner).
    const sub = await db.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: {
        userId: g.session.sub,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: body.userAgent ?? null,
      },
      update: {
        userId: g.session.sub,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: body.userAgent ?? null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "PushSubscription",
      entityId: sub.id,
      meta: { endpoint: body.endpoint.slice(0, 40) },
      ip: getClientIp(req),
      userAgent: req.headers.get("user-agent"),
    })

    return ok({ id: sub.id, subscribed: true })
  })
}

/** DELETE /api/v1/push — remove one of the current user's own subscriptions. */
export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    let endpoint: string | null = new URL(req.url).searchParams.get("endpoint")
    if (!endpoint) {
      const raw = (await req.json().catch(() => null)) as { endpoint?: unknown } | null
      endpoint = typeof raw?.endpoint === "string" ? raw.endpoint : null
    }
    if (!endpoint) return fail("VALIDATION_ERROR", "endpoint is required", 422)

    const existing = await db.pushSubscription.findUnique({ where: { endpoint } })
    if (!existing || existing.userId !== g.session.sub) {
      return fail("NOT_FOUND", "Subscription not found", 404)
    }

    await db.pushSubscription.delete({ where: { id: existing.id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "PushSubscription",
      entityId: existing.id,
      meta: { endpoint: endpoint.slice(0, 40) },
      ip: getClientIp(req),
      userAgent: req.headers.get("user-agent"),
    })

    return ok({ subscribed: false })
  })
}
