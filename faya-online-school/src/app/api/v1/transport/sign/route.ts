// FUT-10 batch 2: the driver's device posts a handover signature.
//
// POST /api/v1/transport/sign
//   Authenticated by the VEHICLE'S DEVICE KEY (body.deviceKey) — the same
//   key the GPS pings use, no session. The driver's tablet shows the pad,
//   the responsible adult signs, and the device posts the image. The student
//   must ride a route served by THIS vehicle (an active assignment) and
//   belong to the vehicle's school; anything else answers a generic 403 so
//   the endpoint cannot be used to enumerate students. Unknown and wrong
//   keys answer the same 401, a lying device clock is clamped, and the image
//   is stored verbatim — the server never redraws a signature.
import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { clampCapturedAt, isSignatureDataUrl, SIGNATURE_DATA_MAX_CHARS } from "@/lib/transport-signatures"
import { z } from "zod"

const signSchema = z.object({
  deviceKey: z.string().min(16).max(128),
  studentId: z.string().min(1).max(64),
  direction: z.enum(["PICKUP", "DROPOFF"]),
  signedByName: z.string().trim().min(2).max(80),
  stopName: z.string().trim().min(1).max(120).optional(),
  signatureData: z.string().max(SIGNATURE_DATA_MAX_CHARS).refine(isSignatureDataUrl, {
    message: "signatureData must be a data:image/png or data:image/svg+xml base64 data URL",
  }),
  capturedAt: z.string().datetime({ offset: true }).optional(),
})

/** POST /api/v1/transport/sign */
export async function POST(req: Request) {
  return handle(async () => {
    const parsed = signSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const limiter = rateLimit(`sign:${getClientIp(req)}`, 60, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many requests — slow down", 429, { retryAfterSec: limiter.retryAfterSec })
    }

    const vehicle = await db.vehicle.findUnique({ where: { deviceKey: body.deviceKey }, select: { id: true, schoolId: true, plateNo: true, isActive: true } })
    // Wrong and unknown keys answer identically: no key probing.
    if (!vehicle || !vehicle.isActive) {
      return fail("UNAUTHENTICATED", "Unknown device key", 401)
    }

    // The student must ride a route THIS vehicle serves, on an active
    // assignment, at the vehicle's school. Any other case (unknown id,
    // another school, no assignment, a different bus) answers the same
    // generic refusal — nothing about which students exist leaks out.
    const assignment = await db.studentTransport.findFirst({
      where: {
        studentId: body.studentId,
        route: { vehicleId: vehicle.id, schoolId: vehicle.schoolId },
        student: { schoolId: vehicle.schoolId, status: "ACTIVE" },
      },
      select: { id: true, routeId: true },
    })
    if (!assignment) {
      return fail("FORBIDDEN", "Student is not on this vehicle's route", 403)
    }

    const now = new Date()
    const capturedAt = body.capturedAt ? clampCapturedAt(new Date(body.capturedAt), now) : now

    const record = await db.transportHandoverSignature.create({
      data: {
        schoolId: vehicle.schoolId,
        vehicleId: vehicle.id,
        // The route comes from the assignment found above, not from the
        // request — the device cannot claim another route.
        routeId: assignment.routeId,
        studentId: body.studentId,
        direction: body.direction,
        stopName: body.stopName,
        signedByName: body.signedByName,
        signatureData: body.signatureData,
        capturedAt,
      },
      select: { id: true, capturedAt: true, routeId: true },
    })

    await logAudit({
      userId: null,
      action: "TRANSPORT_HANDOVER",
      entity: "TransportHandoverSignature",
      entityId: record.id,
      meta: { plateNo: vehicle.plateNo, studentId: body.studentId, direction: body.direction, keyPrefix: body.deviceKey.slice(0, 6) },
      ip: getClientIp(req),
    })

    return ok(
      { handoverId: record.id, studentId: body.studentId, direction: body.direction, capturedAt: record.capturedAt.toISOString() },
      201,
    )
  })
}
