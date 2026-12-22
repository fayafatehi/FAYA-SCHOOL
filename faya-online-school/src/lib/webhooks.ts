// Outbound webhook engine: HMAC-signed event deliveries with a persisted
// delivery log. Server-only — never import this module from client components.
import { createHmac, randomBytes } from "node:crypto"

import { db } from "@/lib/prisma"

export const WEBHOOK_EVENTS = ["invoice.created", "payment.recorded", "invoice.overdue", "announcement.created", "exam.published", "student.admitted", "test.ping"] as const

const TIMEOUT_MS = 8000

/** HMAC-SHA256 over `${timestamp}.${body}`, hex-encoded. */
export function signPayload(secret: string, body: string, timestamp: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")
}

/** Parses a subscription's events JSON; ["*"] or an explicit match subscribes. */
export function isSubscribed(eventsJson: string, event: string): boolean {
  try {
    const events = JSON.parse(eventsJson)
    if (!Array.isArray(events)) return false
    return events.includes("*") || events.includes(event)
  } catch {
    return false
  }
}

/** "whsec_" + 32 random hex bytes. */
export function newWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("hex")}`
}

interface DeliveryTarget {
  url: string
  secret: string
}

interface DeliveryResult {
  status: "SUCCESS" | "FAILED"
  responseStatus: number | null
  lastError: string | null
  deliveredAt: Date | null
}

/**
 * POSTs the payload to the endpoint with signed headers and persists the
 * outcome on the delivery row (including the attempt counter).
 * 2xx → SUCCESS; 4xx → FAILED (terminal); 5xx/network → FAILED (retryable
 * via the deliveries retry endpoint).
 */
async function attemptDelivery(sub: DeliveryTarget, deliveryId: string, event: string, body: string): Promise<DeliveryResult> {
  const ts = Date.now().toString()
  let result: DeliveryResult = {
    status: "FAILED",
    responseStatus: null,
    lastError: "Delivery did not complete",
    deliveredAt: null,
  }
  try {
    const res = await fetch(sub.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-FAYA-Event": event,
        "X-FAYA-Timestamp": ts,
        "X-FAYA-Signature": signPayload(sub.secret, body, ts),
        "X-FAYA-Delivery": deliveryId,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) {
      result = { status: "SUCCESS", responseStatus: res.status, lastError: null, deliveredAt: new Date() }
    } else if (res.status >= 500) {
      result = { status: "FAILED", responseStatus: res.status, lastError: `Upstream error ${res.status} (retryable)`, deliveredAt: null }
    } else {
      result = { status: "FAILED", responseStatus: res.status, lastError: `Endpoint rejected with status ${res.status} (no retry)`, deliveredAt: null }
    }
  } catch (e) {
    result = { status: "FAILED", responseStatus: null, lastError: `Network error: ${(e as Error).message} (retryable)`, deliveredAt: null }
  }

  const current = await db.webhookDelivery.findUnique({ where: { id: deliveryId }, select: { attempts: true } })
  await db.webhookDelivery.update({
    where: { id: deliveryId },
    data: {
      status: result.status,
      responseStatus: result.responseStatus,
      lastError: result.lastError,
      deliveredAt: result.deliveredAt,
      attempts: (current?.attempts ?? 0) + 1,
    },
  })
  return result
}

/**
 * Dispatches an event to every ACTIVE subscription of the school subscribed
 * to it. Failures are contained: a broken endpoint (or a storage error) never
 * throws into the host request — callers get a dispatched count back.
 */
export async function emitWebhook(schoolId: string, event: string, payload: Record<string, unknown>): Promise<{ dispatched: number }> {
  try {
    const subs = await db.webhookSubscription.findMany({
      where: { schoolId, isActive: true },
    })
    const targets = subs.filter((s) => isSubscribed(s.events, event))
    for (const sub of targets) {
      const body = JSON.stringify({ event, occurredAt: new Date().toISOString(), data: payload })
      const delivery = await db.webhookDelivery.create({
        data: { subscriptionId: sub.id, event, payload: body },
      })
      await attemptDelivery(sub, delivery.id, event, body)
    }
    return { dispatched: targets.length }
  } catch (e) {
    console.error(`[webhooks] emit "${event}" failed:`, e)
    return { dispatched: 0 }
  }
}

/** Force-delivers a test.ping to one subscription regardless of its event filter. */
export async function pingSubscription(subscriptionId: string): Promise<{ status: string } | null> {
  const sub = await db.webhookSubscription.findUnique({ where: { id: subscriptionId } })
  if (!sub) return null
  const body = JSON.stringify({
    event: "test.ping",
    occurredAt: new Date().toISOString(),
    data: { subscriptionId: sub.id, note: "Test ping from FAYA admin" },
  })
  const delivery = await db.webhookDelivery.create({
    data: { subscriptionId: sub.id, event: "test.ping", payload: body },
  })
  const result = await attemptDelivery(sub, delivery.id, "test.ping", body)
  return { status: result.status }
}

/** Re-posts a stored delivery payload with a fresh signature/timestamp. */
export async function retryDelivery(deliveryId: string): Promise<{ status: string; responseStatus: number | null } | null> {
  const delivery = await db.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: { subscription: { select: { url: true, secret: true } } },
  })
  if (!delivery) return null
  const result = await attemptDelivery(delivery.subscription, delivery.id, delivery.event, delivery.payload)
  return { status: result.status, responseStatus: result.responseStatus }
}
