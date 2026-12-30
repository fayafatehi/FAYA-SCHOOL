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
import { clampRecordedAt, PINGS_KEPT_PER_VEHICLE } from "@/lib/transport-tracking"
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
    const parsed = trackSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const limiter = rateLimit(`track:${getClientIp(req)}`, 120, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many pings — slow down", 429, { retryAfterSec: limiter.retryAfterSec })
    }

    const vehicle = await db.vehicle.findUnique({ where: { deviceKey: body.deviceKey }, select: { id: true, plateNo: true, isActive: true } })
    // Wrong and unknown keys answer identically: no key probing.
    if (!vehicle || !vehicle.isActive) {
      return fail("UNAUTHENTICATED", "Unknown device key", 401)
    }

    const now = new Date()
    const recordedAt = body.recordedAt ? clampRecordedAt(new Date(body.recordedAt), now) : now

    const ping = await db.$transaction(async (tx) => {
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
      // Keep the history bounded: newest PINGS_KEPT_PER_VEHICLE rows survive.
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
      return created
    })

    await logAudit({
      userId: null,
      action: "TRANSPORT_PING",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: vehicle.plateNo, pingId: ping.id, keyPrefix: body.deviceKey.slice(0, 6) },
      ip: getClientIp(req),
    })

    return ok({ vehicleId: vehicle.id, pingId: ping.id, recordedAt: ping.recordedAt.toISOString() }, 201)
  })
}
