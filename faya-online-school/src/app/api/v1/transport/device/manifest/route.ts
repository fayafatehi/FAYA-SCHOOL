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
import { matchesBlockedGuardian, phoneStaff } from "@/lib/pickup-block"
import { hashDeviceKey, driverKeyValid } from "@/lib/transport-tracking"
import { z } from "zod"

const manifestSchema = z.object({ deviceKey: z.string().min(16).max(128) })

/** POST /api/v1/transport/device/manifest */
export async function POST(req: Request) {
  return handle(async () => {
    // U4: the bus hidden — the device endpoints close with the area.
    const { hiddenAreas, isAreaOff } = await import("@/lib/areas")
    if (isAreaOff("/api/v1/transport", "api", await hiddenAreas(db))) {
      return fail("AREA_OFF", "The school does not use this area", 404)
    }
    const parsed = manifestSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }

    const limiter = rateLimit(`manifest:${getClientIp(req)}`, 30, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many requests — slow down", 429, { retryAfterSec: limiter.retryAfterSec })
    }

    // K5: the tablet authenticates with the DRIVER key (hashed, expiring) —
    // separate from the GPS device key, which can only post positions.
    const keyHash = hashDeviceKey(parsed.data.deviceKey)
    const vehicle = await db.vehicle.findFirst({
      where: { driverKeyHash: keyHash },
      select: { id: true, plateNo: true, model: true, driverName: true, driverPhone: true, isActive: true, driverKeyHash: true, driverKeyExpiresAt: true },
    })
    // Wrong, unknown, expired and switched-off keys answer identically.
    if (!vehicle || !vehicle.isActive || !driverKeyValid(vehicle.driverKeyHash, vehicle.driverKeyExpiresAt, new Date())) {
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
          select: {
            stopName: true,
            student: {
              select: { id: true, fullName: true, fullNameAr: true, guardians: { select: { id: true, accessBlocked: true, guardian: { select: { fullName: true, fullNameAr: true, phone: true } } } }, pickupPeople: { select: { id: true, name: true, phone: true } } },
            },
          },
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
        student: { select: { fullName: true, fullNameAr: true } },
      },
    })

    // L4.6: no part of the key ever reaches a log line.
    await logAudit({
      userId: null,
      action: "TRANSPORT_DEVICE_MANIFEST",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: vehicle.plateNo },
      ip: getClientIp(req),
    })

    // L4.4: the staff who may allow a pickup by phone. The sign route checks
    // the choice against the same rule.
    const phoneStaffList = await phoneStaff()

    return ok({
      vehicle: { plateNo: vehicle.plateNo, model: vehicle.model, driverName: vehicle.driverName, driverPhone: vehicle.driverPhone },
      phoneStaff: phoneStaffList,
      routes: routes.map((r) => ({
        id: r.id,
        name: r.name,
        stops: parseStops(r.stops),
        students: r.students.map((a) => ({
          id: a.student.id,
          fullName: a.student.fullName,
          fullNameAr: a.student.fullNameAr,
          stopName: a.stopName,
          // K5: the pickup list — every unblocked guardian plus the school's
          // added people. Somebody the school added BEFORE the guardian was
          // blocked can be that guardian, so the block is checked here too.
          // The driver chooses from the list; the server checks again.
          pickupList: [
            ...a.student.guardians.filter((l) => !l.accessBlocked).map((l) => ({ pickupPersonId: l.id, name: l.guardian.fullName })),
            ...a.student.pickupPeople
              .filter((p) => !matchesBlockedGuardian(a.student.guardians.filter((l) => l.accessBlocked).map((l) => l.guardian), p))
              .map((p) => ({ pickupPersonId: p.id, name: p.name })),
          ],
        })),
      })),
      handovers: handovers.map((h) => ({
        id: h.id,
        studentName: h.student.fullName,
        studentNameAr: h.student.fullNameAr,
        direction: h.direction,
        stopName: h.stopName,
        signedByName: h.signedByName,
        capturedAt: h.capturedAt.toISOString(),
      })),
    })
  })
}
