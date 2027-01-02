// U3 point 7: the signature checks of the two result routes. The RAW BODY is
// checked before anything is parsed. Always timingSafeEqual. Wrong: 401 and
// nothing is written.
//  - Meta: X-Hub-Signature-256, "sha256=" + HMAC-SHA256 of the raw body with
//    the app secret.
//  - Resend: svix-id, svix-timestamp, svix-signature — HMAC-SHA256 over
//    "id.timestamp.body" with the base64 part of the secret after whsec_, in
//    base64, several signatures possible, older than 5 minutes refused.
import { createHmac, timingSafeEqual } from "node:crypto"

export function safeEqual(a: string | Buffer, b: string | Buffer): boolean {
  const ab = typeof a === "string" ? Buffer.from(a) : a
  const bb = typeof b === "string" ? Buffer.from(b) : b
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}

/** Meta: "sha256=" + HMAC-SHA256(rawBody, appSecret). */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")
  return safeEqual(header.slice("sha256=".length), expected)
}

/** Resend (svix): HMAC-SHA256 over "id.timestamp.body" with the base64 part
 *  of the secret after whsec_, output in base64. Several signatures can be
 *  carried (v1,sig1 v1,sig2 ...) — one must match. Older than 5 minutes
 *  refused. */
export function verifyResendSignature(
  rawBody: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  whsec: string
): { ok: boolean; tooOld?: boolean } {
  if (!headers.id || !headers.timestamp || !headers.signature) return { ok: false }
  const ts = Number(headers.timestamp)
  if (!Number.isFinite(ts)) return { ok: false }
  const ageMs = Date.now() - ts * 1000
  if (Math.abs(ageMs) > 5 * 60_000) return { ok: false, tooOld: true }

  const secretB64 = whsec.startsWith("whsec_") ? whsec.slice("whsec_".length) : whsec
  const key = Buffer.from(secretB64, "base64")
  const signedContent = `${headers.id}.${headers.timestamp}.${rawBody}`
  const expected = createHmac("sha256", key).update(signedContent, "utf8").digest("base64")

  const candidates = headers.signature.split(" ").flatMap((part) => {
    const [version, sig] = part.split(",")
    return version === "v1" && sig ? [sig] : []
  })
  if (candidates.length === 0) return { ok: false }
  for (const sig of candidates) {
    if (safeEqual(sig, expected)) return { ok: true }
  }
  return { ok: false }
}

/** The signing probes the tests use (the same schemes, both sides). */
export function signMeta(rawBody: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`
}

export function signResend(id: string, timestamp: number, rawBody: string, whsec: string): string {
  const secretB64 = whsec.startsWith("whsec_") ? whsec.slice("whsec_".length) : whsec
  const key = Buffer.from(secretB64, "base64")
  const sig = createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`, "utf8").digest("base64")
  return `v1,${sig}`
}
