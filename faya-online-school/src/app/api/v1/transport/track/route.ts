// FUT-10 batch 1: the device endpoint — a GPS tracker posts its position.
//
// POST /api/v1/transport/track
//   Authenticated by the VEHICLE'S DEVICE KEY (body.deviceKey), not by a
//   session: cheap trackers post from a phone or a dedicated device, and a
//   key can be rotated by the school at any time. Unknown and wrong keys
//   answer the same 401 so keys cannot be probed. The ping is clamped (a
//   device clock cannot claim the future), stored, and the vehicle's history
//   is pruned to the newest PINGS_KEPT_PER_VEHICLE rows in the same
//   transaction. Positions are never invented — the endpoint stores exactly
//   what the device reports and nothing reads it back to the device.
import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { clampRecordedAt, PINGS_KEPT_PER_VEHICLE, hashDeviceKey, positionDays } from "@/lib/transport-tracking"
import { z } from "zod"

const trackSchema = z.object({
  deviceKey: z.string().min(16).max(128),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(200).optional(),
  headingDeg: z.number().min(0).max(360).optional(),
  recordedAt: z.string().datetime({ offset: true }).optional(),
})

/** POST /api/v1/transport/track */
export async function POST(req: Request) {
  return handle(async () => {
    // U4: the bus hidden — the device endpoints close with the area.
    const { hiddenAreas, isAreaOff } = await import("@/lib/areas")
    if (isAreaOff("/api/v1/transport", "api", await hiddenAreas(db))) {
      return fail("AREA_OFF", "The school does not use this area", 404)
    }
    const parsed = trackSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const limiter = rateLimit(`track:${getClientIp(req)}`, 120, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many pings — slow down", 429, { retryAfterSec: limiter.retryAfterSec })
    }

    // K5: the GPS device key is only a stored SHA-256 hash, and it can only
    // post positions. Refusals are audited (one line per refusal); a connect
    // (the first ping after a quiet period) is audited once — not per ping.
    const keyHash = hashDeviceKey(body.deviceKey)
    const vehicle = await db.vehicle.findFirst({
      where: { deviceKeyHash: keyHash },
      select: { id: true, schoolId: true, plateNo: true, isActive: true },
    })
    if (!vehicle || !vehicle.isActive) {
      // L4.6: at most ONE refused line per address per minute, and no part
      // of the key in any log. The per-ping TRANSPORT_PING lines are gone
      // entirely — five positions were five log lines.
      if (!rateLimit(`ping-refused-log:${getClientIp(req)}`, 1, 60_000).allowed) {
        return fail("UNAUTHENTICATED", "Unknown device key", 401)
      }
      await logAudit({
        userId: null,
        action: "TRANSPORT_PING_REFUSED",
        entity: "Vehicle",
        entityId: null,
        meta: {},
        ip: getClientIp(req),
      })
      return fail("UNAUTHENTICATED", "Unknown device key", 401)
    }

    const now = new Date()
    const recordedAt = body.recordedAt ? clampRecordedAt(new Date(body.recordedAt), now) : now

    // K5: the position-days window is read OUTSIDE the transaction — a
    // global-client query inside a SQLite transaction deadlocks.
    const days = await positionDays()
    const ping = await db.$transaction(async (tx) => {
      const previous = await tx.vehicleLocationPing.findFirst({
        where: { vehicleId: vehicle.id },
        orderBy: { recordedAt: "desc" },
        select: { recordedAt: true },
      })
      // K5: a CONNECT is audited once — when the previous ping is older than
      // 30 minutes (or there is none). The write happens after the commit.
      const isConnect = !previous || now.getTime() - previous.recordedAt.getTime() > 30 * 60_000
      const created = await tx.vehicleLocationPing.create({
        data: {
          vehicleId: vehicle.id,
          lat: body.lat,
          lng: body.lng,
          speedKmh: body.speedKmh,
          headingDeg: body.headingDeg,
          recordedAt,
        },
        select: { id: true, recordedAt: true },
      })
      // Keep the history bounded twice over: the newest
      // PINGS_KEPT_PER_VEHICLE rows survive, AND positions older than the
      // school's set number of days (7 at first) are deleted.
      const keep = await tx.vehicleLocationPing.findMany({
        where: { vehicleId: vehicle.id },
        orderBy: { recordedAt: "desc" },
        take: PINGS_KEPT_PER_VEHICLE,
        select: { id: true, recordedAt: true },
      })
      if (keep.length >= PINGS_KEPT_PER_VEHICLE) {
        const oldestKept = keep[keep.length - 1].recordedAt
        await tx.vehicleLocationPing.deleteMany({ where: { vehicleId: vehicle.id, recordedAt: { lt: oldestKept } } })
      }
      if (days > 0) {
        await tx.vehicleLocationPing.deleteMany({
          where: { vehicleId: vehicle.id, recordedAt: { lt: new Date(now.getTime() - days * 24 * 60 * 60_000) } },
        })
      }
      return { created, isConnect }
    })

    if (ping.isConnect && rateLimit(`ping-connect-log:${getClientIp(req)}`, 1, 60_000).allowed) {
      // L4.6: one connect line at most per address per minute.
      await logAudit({
        userId: null,
        action: "TRANSPORT_DEVICE_CONNECT",
        entity: "Vehicle",
        entityId: vehicle.id,
        meta: { plateNo: vehicle.plateNo },
        ip: getClientIp(req),
      })
    }

    return ok({ vehicleId: vehicle.id, pingId: ping.created.id, recordedAt: ping.created.recordedAt.toISOString() }, 201)
  })
}
