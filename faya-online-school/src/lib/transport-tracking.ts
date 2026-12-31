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

// L4.2: the trip windows become real, testable data — POST/PATCH on
// transport/routes accept four HH:MM times and the validation lives here,
// pure, so the tests and the form agree with the server.

export interface TripTimeInput {
  tripStartMorning?: string | null
  tripEndMorning?: string | null
  tripStartAfternoon?: string | null
  tripEndAfternoon?: string | null
}

export interface TripTimes {
  tripStartMorning: string | null
  tripEndMorning: string | null
  tripStartAfternoon: string | null
  tripEndAfternoon: string | null
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10))
  return h * 60 + m
}

/** L4.2: validate the four trip windows sent to POST/PATCH transport/routes.
 *  Rules: every present value is a real HH:MM time; a window is ALL OR
 *  NOTHING (a start without an end is refused); the end is after the start
 *  (a window cannot cross midnight — school trips do not); and the morning
 *  and afternoon windows never overlap. Everything absent means "no times
 *  set" — the route keeps working, the admin list warns about it. */
export function validateTripTimes(input: TripTimeInput): { ok: true; value: TripTimes } | { ok: false; error: string } {
  const fields: (keyof TripTimeInput)[] = ["tripStartMorning", "tripEndMorning", "tripStartAfternoon", "tripEndAfternoon"]
  for (const f of fields) {
    const v = input[f]
    if (v !== undefined && v !== null && v !== "" && !HHMM.test(v)) {
      return { ok: false, error: `${f} must be a time in HH:MM format` }
    }
  }
  const morning = [input.tripStartMorning, input.tripEndMorning].map((v) => (v === "" ? undefined : v))
  const afternoon = [input.tripStartAfternoon, input.tripEndAfternoon].map((v) => (v === "" ? undefined : v))
  for (const [label, pair] of [["morning", morning], ["afternoon", afternoon]] as const) {
    const [start, end] = pair
    if ((start === undefined || start === null) !== (end === undefined || end === null)) {
      return { ok: false, error: `The ${label} window needs both a start and an end (or neither)` }
    }
    if (start && end && toMinutes(end) <= toMinutes(start)) {
      return { ok: false, error: `The ${label} window's end must be after its start` }
    }
  }
  if (morning[0] && morning[1] && afternoon[0] && afternoon[1]) {
    const m0 = toMinutes(morning[0]!), m1 = toMinutes(morning[1]!), a0 = toMinutes(afternoon[0]!), a1 = toMinutes(afternoon[1]!)
    if (m0 < a1 && a0 < m1) {
      return { ok: false, error: "The morning and afternoon windows must not overlap" }
    }
  }
  const clean = (v: string | null | undefined) => (v === undefined || v === null || v === "" ? null : v)
  return {
    ok: true,
    value: {
      tripStartMorning: clean(input.tripStartMorning),
      tripEndMorning: clean(input.tripEndMorning),
      tripStartAfternoon: clean(input.tripStartAfternoon),
      tripEndAfternoon: clean(input.tripEndAfternoon),
    },
  }
}
