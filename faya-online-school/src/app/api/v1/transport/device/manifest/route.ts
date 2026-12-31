// FUT-10 batch 3: the driver console's device endpoint.
//
// POST /api/v1/transport/device/manifest
//   Authenticated by the VEHICLE'S DEVICE KEY (body.deviceKey) — the same
//   key the GPS pings and the signature posts use, no session. The driver's
//   tablet stores the key and asks for its manifest: the vehicle, the routes
//   it serves with their active students (name + stop only), and the newest
//   handover records so the driver sees what is already captured. Wrong and
//   unknown keys answer the same 401, exactly like /track and /sign. Names
//   of the children are visible to whoever holds the key — that is the same
//   trust the capture endpoint already grants, one level shallower.
import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { parseStops } from "@/lib/transport"
import { z } from "zod"

const manifestSchema = z.object({ deviceKey: z.string().min(16).max(128) })

/** POST /api/v1/transport/device/manifest */
export async function POST(req: Request) {
  return handle(async () => {
    const parsed = manifestSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }

    const limiter = rateLimit(`manifest:${getClientIp(req)}`, 30, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many requests — slow down", 429, { retryAfterSec: limiter.retryAfterSec })
    }

    const vehicle = await db.vehicle.findUnique({
      where: { deviceKey: parsed.data.deviceKey },
      select: { id: true, plateNo: true, model: true, driverName: true, driverPhone: true, isActive: true },
    })
    // Wrong and unknown keys answer identically: no key probing.
    if (!vehicle || !vehicle.isActive) {
      return fail("UNAUTHENTICATED", "Unknown device key", 401)
    }

    const routes = await db.transportRoute.findMany({
      where: { vehicleId: vehicle.id },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        stops: true,
        students: {
          where: { student: { status: "ACTIVE" } },
          orderBy: { stopName: "asc" },
          select: { stopName: true, student: { select: { id: true, fullName: true } } },
        },
      },
    })

    const handovers = await db.transportHandoverSignature.findMany({
      where: { vehicleId: vehicle.id },
      orderBy: { capturedAt: "desc" },
      take: 20,
      select: {
        id: true,
        direction: true,
        stopName: true,
        signedByName: true,
        capturedAt: true,
        student: { select: { fullName: true } },
      },
    })

    await logAudit({
      userId: null,
      action: "TRANSPORT_DEVICE_MANIFEST",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: vehicle.plateNo, keyPrefix: parsed.data.deviceKey.slice(0, 6) },
      ip: getClientIp(req),
    })

    return ok({
      vehicle: { plateNo: vehicle.plateNo, model: vehicle.model, driverName: vehicle.driverName, driverPhone: vehicle.driverPhone },
      routes: routes.map((r) => ({
        id: r.id,
        name: r.name,
        stops: parseStops(r.stops),
        students: r.students.map((a) => ({ id: a.student.id, fullName: a.student.fullName, stopName: a.stopName })),
      })),
      handovers: handovers.map((h) => ({
        id: h.id,
        studentName: h.student.fullName,
        direction: h.direction,
        stopName: h.stopName,
        signedByName: h.signedByName,
        capturedAt: h.capturedAt.toISOString(),
      })),
    })
  })
}
