// FUT-10 batch 2: digital handover signatures — the pure pieces shared by the
// sign and signatures endpoints.
//
// When the bus hands a student to their guardian (DROPOFF) or takes them
// aboard (PICKUP), the responsible adult signs on the driver's device and the
// device posts the drawn image with the VEHICLE'S DEVICE KEY (no session —
// the same key the GPS pings use). The image is stored verbatim and shown to
// the family: who signed, where, and when. Signatures are never pruned —
// they are the record of a handover, not position telemetry.
import { FUTURE_PING_TOLERANCE_MS } from "@/lib/transport-tracking"

export type HandoverDirection = "PICKUP" | "DROPOFF"

/** Newest handovers listed per request — signatures are bounded by daily life,
 *  not pruned. */
export const HANDOVERS_LISTED = 20

/** A signature image may be a PNG (what a real pad produces) or an SVG
 *  (what a web pad produces), as a base64 data URL, at most this many
 *  characters. A compact pad bitmap sits well under it. */
export const SIGNATURE_DATA_MAX_CHARS = 60_000

const SIGNATURE_PREFIXES = ["data:image/png;base64,", "data:image/svg+xml;base64,"] as const

/** A device clock a little off is fine; one claiming the future is clamped —
 *  the same tolerance the GPS pings use. */
export function clampCapturedAt(capturedAt: Date, now: Date): Date {
  return capturedAt.getTime() > now.getTime() + FUTURE_PING_TOLERANCE_MS ? now : capturedAt
}

/** True when `value` is a data URL this system accepts as a signature:
 *  a known image MIME, real base64 that decodes to something image-sized,
 *  and — for SVG, which is text — no script element inside. */
export function isSignatureDataUrl(value: string): boolean {
  const prefix = SIGNATURE_PREFIXES.find((p) => value.startsWith(p))
  if (!prefix) return false
  const b64 = value.slice(prefix.length)
  if (b64.length < 24 || b64.length % 4 !== 0) return false
  let decoded: string
  try {
    decoded = Buffer.from(b64, "base64").toString("latin1")
  } catch {
    return false
  }
  if (decoded.length < 16) return false
  if (prefix.includes("svg") && /<script[\s>]/i.test(decoded)) return false
  return true
}
