// Pure web-push helpers shared by the server sender and the browser client.
// No Prisma, no web-push import: safe for Jest, edge and client bundles.

export type PushPayload = {
  title: string
  body: string
  url?: string
  tag?: string
}

/** Default title used when a payload arrives without a usable one. */
const DEFAULT_TITLE = "FAYA School"
const MAX_TITLE = 120
const MAX_BODY = 500

/** Serialize the notification payload shown by the service worker (P8-04). */
export function buildPushPayload(payload: Partial<PushPayload>): string {
  const title =
    typeof payload.title === "string" && payload.title.trim().length > 0
      ? payload.title.trim().slice(0, MAX_TITLE)
      : DEFAULT_TITLE
  const body = typeof payload.body === "string" ? payload.body.slice(0, MAX_BODY) : ""
  return JSON.stringify({
    title,
    body,
    ...(typeof payload.url === "string" && payload.url.length > 0 ? { url: payload.url } : {}),
    ...(typeof payload.tag === "string" && payload.tag.length > 0 ? { tag: payload.tag } : {}),
  })
}

/**
 * Convert a URL-safe base64 VAPID public key into the bytes that
 * pushManager.subscribe expects (applicationServerKey). Padded, and with the
 * base64url alphabet mapped back to standard base64.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const clean = typeof base64String === "string" ? base64String.trim() : ""
  const padding = "=".repeat((4 - (clean.length % 4)) % 4)
  const base64 = (clean + padding).replace(/-/g, "+").replace(/_/g, "/")
  const raw = typeof atob === "function" ? atob(base64) : Buffer.from(base64, "base64").toString("binary")
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i)
  return output
}
