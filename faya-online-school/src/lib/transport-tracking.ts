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

// ─── K5: hashed device keys, trip windows, position retention ───

import { createHash } from "crypto"
import { db } from "@/lib/prisma"

/** Only a SHA-256 hash of a device key is stored: a database leak must not
 *  yield usable keys. The plaintext exists once — in the rotate answer. */
export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(key).digest("hex")
}

/** Generates a device key and its hash (the plaintext is shown once). */
export function generateKeyPair(): { key: string; hash: string } {
  const key = randomBytes(32).toString("hex")
  return { key, hash: hashDeviceKey(key) }
}

export const KEY_SETTINGS = {
  /** Days before the driver tablet key expires ("ends"). */
  driverKeyDays: "transport.driverKeyDays",
  /** Days a GPS position is kept. */
  positionDays: "transport.positionDays",
} as const

export async function driverKeyDays(): Promise<number> {
  const row = await db.setting.findUnique({ where: { key: KEY_SETTINGS.driverKeyDays } })
  const n = Number(row?.value ?? 30)
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 365) : 30
}

export async function positionDays(): Promise<number> {
  const row = await db.setting.findUnique({ where: { key: KEY_SETTINGS.positionDays } })
  const n = Number(row?.value ?? 7)
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 90) : 7
}

/** Is a driver key still valid: present, unexpired, and the vehicle active. */
export function driverKeyValid(hash: string | null, expiresAt: Date | null, now: Date): boolean {
  if (!hash) return false
  return !expiresAt || expiresAt.getTime() > now.getTime()
}

/** Which trip window a moment falls into, judged against a route's
 *  HH:MM windows (start inclusive, end inclusive). */
export interface TripWindows {
  morning?: [string, string] | null
  afternoon?: [string, string] | null
}

export function tripForMoment(moment: Date, windows: TripWindows, timezone: string): "MORNING" | "AFTERNOON" | null {
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false })
  const hhmm = fmt.format(moment)
  for (const [trip, window] of [["MORNING", windows.morning], ["AFTERNOON", windows.afternoon]] as const) {
    if (window && window[0] && window[1] && window[0] <= hhmm && hhmm <= window[1]) return trip
  }
  return null
}

/** The school-day (Y-M-D in the school's zone) of a moment — the trip key. */
export function tripDayOf(moment: Date, timezone: string): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(moment)
  return new Date(`${ymd}T00:00:00Z`)
}
