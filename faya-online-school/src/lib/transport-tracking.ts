// FUT-10 batch 1: GPS bus tracking — the pure pieces shared by the track,
// device-key and live endpoints.
//
// A GPS device on a vehicle posts pings with the vehicle's deviceKey (no
// session — cheap trackers post from a phone or a dedicated device). Staff
// with transport:read see every vehicle's latest position; a student or
// parent sees only the vehicle of the route their child (or they) ride.
// Staleness is a documented ladder: LIVE under 2 minutes, STALE under 15,
// OFFLINE otherwise. Nothing here invents positions.
import { randomBytes } from "crypto"

/** Pings kept per vehicle — the table stays bounded and the route history
 *  of a school day comfortably fits. */
export const PINGS_KEPT_PER_VEHICLE = 200

/** A ping newer than this is clamped to now (a lying device clock cannot
 *  claim the future). */
export const FUTURE_PING_TOLERANCE_MS = 5 * 60_000

export type PingFreshness = "LIVE" | "STALE" | "OFFLINE"

/** Documented staleness ladder, in milliseconds. */
export const FRESHNESS_LIMITS: { maxAgeMs: number; freshness: PingFreshness }[] = [
  { maxAgeMs: 2 * 60_000, freshness: "LIVE" },
  { maxAgeMs: 15 * 60_000, freshness: "STALE" },
]

/** How fresh a ping is, judged against `now`. */
export function pingFreshness(recordedAt: Date, now: Date): PingFreshness {
  const age = now.getTime() - recordedAt.getTime()
  for (const limit of FRESHNESS_LIMITS) {
    if (age < limit.maxAgeMs) return limit.freshness
  }
  return "OFFLINE"
}

/** The device key: 32 random bytes, hex. Shown once at rotation. */
export function generateDeviceKey(): string {
  return randomBytes(32).toString("hex")
}

/** A device clock a little off is fine; one claiming the future is clamped. */
export function clampRecordedAt(recordedAt: Date, now: Date): Date {
  return recordedAt.getTime() > now.getTime() + FUTURE_PING_TOLERANCE_MS ? now : recordedAt
}
