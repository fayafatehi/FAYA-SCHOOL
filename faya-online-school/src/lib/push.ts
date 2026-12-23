// Server-side Web Push sender (P8-04). Loads a user's PushSubscription rows
// and delivers JSON payloads through the web-push VAPID flow. When the VAPID
// environment keys are missing the sender is a graceful no-op (zeros), so
// callers never need to branch on push being enabled. Expired subscriptions
// (404/410 from the push service) are removed automatically.

import { db } from "@/lib/prisma"
import { createRequire } from "module"
import { buildPushPayload, type PushPayload } from "@/lib/push-util"

// web-push is CommonJS and exposes no default under Turbopack's ESM interop.
const require = createRequire(import.meta.url)
const webpush = require("web-push") as typeof import("web-push")

const DEFAULT_SUBJECT = "mailto:admin@faya.school"

let vapidReady = false

/** True only when both VAPID keys are present in the environment. */
export function vapidConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
}

/** Configure the web-push library once per process. */
function ensureVapid(): void {
  if (vapidReady) return
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) return
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || DEFAULT_SUBJECT, publicKey, privateKey)
  vapidReady = true
}

export type PushResult = { sent: number; failed: number; removed: number }

/** Deliver one push payload to every device registered by the user. Never throws. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<PushResult> {
  const zeros = { sent: 0, failed: 0, removed: 0 }
  try {
    if (!vapidConfigured()) return zeros
    ensureVapid()

    const subs = await db.pushSubscription.findMany({ where: { userId } })
    if (subs.length === 0) return zeros

    const data = buildPushPayload(payload)
    const result = { sent: 0, failed: 0, removed: 0 }
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          data
        )
        result.sent++
      } catch (e) {
        const err = e as { statusCode?: number }
        if (err.statusCode === 404 || err.statusCode === 410) {
          // Subscription expired/revoked on the browser side: clean it up.
          await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => undefined)
          result.removed++
        } else {
          result.failed++
        }
      }
    }
    return result
  } catch (e) {
    // Push delivery must never break the calling flow (e.g. broadcasts).
    console.error("[push] sendPushToUser failed:", e)
    return zeros
  }
}
