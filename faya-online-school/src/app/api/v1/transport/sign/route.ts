// K5 (plan v3 part B): the driver's tablet posts a handover record.
//
// POST /api/v1/transport/sign
//   Authenticated by the VEHICLE'S DRIVER TABLET KEY (body.driverKey, only a
//   hash is stored; it expires after the school's set number of days). The
//   driver chooses WHO the child was handed to from the child's pickup list
//   (every unblocked guardian plus the school's added people); the server
//   checks that choice. A guardian whose link is BLOCKED is always refused
//   with the fixed driver text — never the reason. Somebody not on the list
//   may only be recorded when the school allowed it by phone (the staff
//   member's name travels with the post); the record carries that mark and
//   the school is told at once. The record time must be within the last 24
//   hours, and one record exists per child + trip + direction — a duplicate
//   keeps the FIRST. Unknown and wrong keys answer the same 401.
import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, getClientIp } from "@/lib/audit"
import { clampCapturedAt, isSignatureDataUrl, SIGNATURE_DATA_MAX_CHARS } from "@/lib/transport-signatures"
import { hashDeviceKey, driverKeyValid, tripForMoment, tripDayOf } from "@/lib/transport-tracking"
import { blockedGuardiansOf, matchesBlockedGuardian, mayAllowByPhone } from "@/lib/pickup-block"
import { z } from "zod"

const signSchema = z.object({
  driverKey: z.string().min(16).max(128),
  studentId: z.string().min(1).max(64),
  direction: z.enum(["PICKUP", "DROPOFF"]),
  signedByName: z.string().trim().min(2).max(80),
  stopName: z.string().trim().min(1).max(120).optional(),
  signatureData: z.string().max(SIGNATURE_DATA_MAX_CHARS).refine(isSignatureDataUrl, {
    message: "signatureData must be a data:image/png or data:image/svg+xml base64 data URL",
  }),
  capturedAt: z.string().datetime({ offset: true }).optional(),
  // The chosen pickup-list entry (a guardian link id or a pickup person id).
  pickupPersonId: z.string().max(64).optional(),
  // Somebody not on the list, allowed by the school over the phone. The
  // staff member is CHOSEN FROM A LIST the server provides (open accounts
  // holding guardians:manage or the PRINCIPAL role) and is CHECKED here —
  // a typed free-text name is never trusted.
  allowedByPhone: z.boolean().optional(),
  allowedByStaffId: z.string().trim().min(1).max(64).optional(),
})

/** The fixed driver-facing text for a blocked guardian — never the reason. */
const BLOCKED_TEXT = "Do not hand over. Call the school."

/** POST /api/v1/transport/sign */
export async function POST(req: Request) {
  return handle(async () => {
    // U4: the bus hidden — the device endpoints close with the area.
    const { hiddenAreas, isAreaOff } = await import("@/lib/areas")
    if (isAreaOff("/api/v1/transport", "api", await hiddenAreas(db))) {
      return fail("AREA_OFF", "The school does not use this area", 404)
    }
    const parsed = signSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    const limiter = rateLimit(`sign:${getClientIp(req)}`, 60, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many requests — slow down", 429, { retryAfterSec: limiter.retryAfterSec })
    }

    const now = new Date()
    const keyHash = hashDeviceKey(body.driverKey)
    const vehicle = await db.vehicle.findFirst({
      where: { driverKeyHash: keyHash },
      select: { id: true, schoolId: true, plateNo: true, isActive: true, driverKeyHash: true, driverKeyExpiresAt: true },
    })
    // Wrong, unknown, expired and switched-off keys answer identically.
    if (!vehicle || !vehicle.isActive || !driverKeyValid(vehicle.driverKeyHash, vehicle.driverKeyExpiresAt, now)) {
      return fail("UNAUTHENTICATED", "Unknown device key", 401)
    }

    // The child must ride a route THIS vehicle serves, on an active
    // assignment, at the vehicle's school, as an ACTIVE student.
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

    // K5: the record time must be within the last 24 hours — a tablet that
    // was offline must not backdate a handover to last week.
    const capturedAt = clampCapturedAt(body.capturedAt ? new Date(body.capturedAt) : now, now)
    if (now.getTime() - capturedAt.getTime() > 24 * 60 * 60_000) {
      return fail("VALIDATION_ERROR", "The record is older than 24 hours — it cannot be accepted", 422)
    }

    // K5: the trip comes from the route's windows at the capture moment; the
    // uniqueness key is (child, school day, trip, direction).
    const school = await db.school.findFirst({ where: { id: vehicle.schoolId }, select: { timezone: true } })
    const timezone = school?.timezone ?? "Asia/Aden"
    const route = await db.transportRoute.findUnique({
      where: { id: assignment.routeId },
      select: { tripStartMorning: true, tripEndMorning: true, tripStartAfternoon: true, tripEndAfternoon: true },
    })
    const trip = tripForMoment(capturedAt, { morning: route?.tripStartMorning && route?.tripEndMorning ? [route.tripStartMorning, route.tripEndMorning] : null, afternoon: route?.tripStartAfternoon && route?.tripEndAfternoon ? [route.tripStartAfternoon, route.tripEndAfternoon] : null }, timezone)
    const tripDay = tripDayOf(capturedAt, timezone)
    if (!trip) {
      return fail("VALIDATION_ERROR", "Outside the route's trip windows — set the trip times on the route first", 422)
    }

    // K5: WHO the child was handed to. On the list = an unblocked guardian
    // link or a school-added pickup person; a BLOCKED guardian is always
    // refused with the fixed text. Not on the list = only with the school's
    // phone authorization.
    let handedToName: string
    let pickupPersonId: string | null = null
    let allowedByPhone = false
    let allowedByStaff: string | null = null
    let allowedByStaffId: string | null = null
    if (body.pickupPersonId) {
      const guardianLink = await db.studentGuardian.findFirst({
        where: { id: body.pickupPersonId, studentId: body.studentId },
        include: { guardian: { select: { fullName: true, user: { select: { isActive: true } } } } },
      })
      if (guardianLink) {
        if (guardianLink.accessBlocked) {
          await tellSchoolBlockedAttempt()
          return fail("FORBIDDEN", BLOCKED_TEXT, 403)
        }
        handedToName = guardianLink.guardian.fullName
        pickupPersonId = null // guardians are on the list by default
      } else {
        const person = await db.transportPickupPerson.findFirst({ where: { id: body.pickupPersonId, studentId: body.studentId } })
        if (!person) return fail("FORBIDDEN", BLOCKED_TEXT, 403)
        // The school may have added this person before the guardian was
        // blocked, or the tablet still shows an older list.
        if (matchesBlockedGuardian(await blockedGuardiansOf(body.studentId), person)) {
          await tellSchoolBlockedAttempt()
          return fail("FORBIDDEN", BLOCKED_TEXT, 403)
        }
        handedToName = person.name
        pickupPersonId = person.id
      }
    } else if (body.allowedByPhone) {
      // L4.4: the staff member comes from the server's own list and is
      // re-checked here — an open account holding guardians:manage or the
      // PRINCIPAL role. The typed person must not match a BLOCKED guardian
      // (normalized compare, English and Arabic): that is exactly the
      // guardian the school took off the list.
      if (!body.allowedByStaffId) {
        return fail("VALIDATION_ERROR", "The staff member who allowed it is required", 422)
      }
      const staff = await db.user.findUnique({
        where: { id: body.allowedByStaffId },
        select: { id: true, isActive: true, fullName: true, roles: { select: { role: { select: { key: true } } } } },
      })
      const canAuthorize = staff && staff.isActive && mayAllowByPhone(staff.roles.map((r) => r.role.key))
      if (!canAuthorize) {
        return fail("FORBIDDEN", "That staff member cannot allow a pickup by phone", 403)
      }
      // The typed name must not be a blocked guardian of THIS child, with or
      // without a word more or less.
      if (matchesBlockedGuardian(await blockedGuardiansOf(body.studentId), { name: body.signedByName })) {
        await tellSchoolBlockedAttempt()
        return fail("FORBIDDEN", BLOCKED_TEXT, 403)
      }
      handedToName = body.signedByName
      allowedByPhone = true
      allowedByStaff = staff.fullName
      allowedByStaffId = staff.id
    } else {
      return fail("VALIDATION_ERROR", "Choose who the child was handed to", 422)
    }

    // One handover record per child + trip day + trip + direction; a
    // duplicate keeps the FIRST record and answers 409.
    const existing = await db.transportHandoverSignature.findUnique({
      where: { studentId_tripDay_trip_direction: { studentId: body.studentId, tripDay: tripDay, trip, direction: body.direction } },
      select: { id: true },
    })
    if (existing) {
      return fail("DUPLICATE", "A handover record already exists for this child, trip and direction", 409)
    }

    const record = await db.transportHandoverSignature.create({
      data: {
        schoolId: vehicle.schoolId,
        vehicleId: vehicle.id,
        routeId: assignment.routeId,
        studentId: body.studentId,
        direction: body.direction,
        trip,
        tripDay,
        stopName: body.stopName,
        // Who signed is who the child was handed to. For somebody from the
        // list the server writes the name of the list, never the one sent.
        signedByName: handedToName,
        handedToName,
        pickupPersonId,
        allowedByPhone,
        allowedByStaff,
        allowedByStaffId,
        signatureData: body.signatureData,
        capturedAt,
      },
      select: { id: true, capturedAt: true, routeId: true, handedToName: true },
    })

    await logAudit({
      userId: null,
      action: "TRANSPORT_HANDOVER",
      entity: "TransportHandoverSignature",
      entityId: record.id,
      meta: { plateNo: vehicle.plateNo, studentId: body.studentId, direction: body.direction, trip, byPhone: allowedByPhone },
      ip: getClientIp(req),
    })

    // K5 + L4.4: a phone-authorized handover is told to the school at once
    // (the administrator and the principal, generic text, no names), and the
    // staff member who allowed it is told about their own record.
    if (allowedByPhone) {
      const recipients = await db.userRole.findMany({
        where: { role: { key: { in: ["SCHOOL_ADMIN", "PRINCIPAL"] } }, user: { isActive: true } },
        select: { userId: true },
      })
      const recipientIds = [...new Set([...recipients.map((r) => r.userId), ...(allowedByStaffId ? [allowedByStaffId] : [])])]
      await db.notification.createMany({
        data: recipientIds.map((r) => ({
          userId: r,
          title: "Handover allowed by phone",
          titleAr: "تسليم تم السماح به هاتفيًا",
          body: "A handover was recorded for somebody not on the pickup list — the school allowed it by phone. Review it in the handover records.",
          bodyAr: "سُجل تسليم لشخص ليس في قائمة الاستلام — سمحت المدرسة بذلك هاتفيًا. راجعه في سجلات التسليم.",
          type: "INFO",
          link: "/admin/transport",
        })),
      })
    }

    return ok(
      {
        handoverId: record.id,
        studentId: body.studentId,
        direction: body.direction,
        trip,
        handedToName: record.handedToName,
        capturedAt: record.capturedAt.toISOString(),
      },
      201,
    )
  })
}

/** L4.4: somebody typed the name of a BLOCKED guardian — the school is told
 *  at once (generic words at the school side; the DRIVER only ever sees the
 *  fixed text, never the reason). */
async function tellSchoolBlockedAttempt(): Promise<void> {
  const recipients = await db.userRole.findMany({
    where: { role: { key: { in: ["SCHOOL_ADMIN", "PRINCIPAL"] } }, user: { isActive: true } },
    select: { userId: true },
  })
  await db.notification.createMany({
    data: recipients.map((r) => ({
      userId: r.userId,
      title: "Blocked pickup attempt",
      titleAr: "محاولة استلام من محظور",
      body: "A handover was refused because the name given matches a guardian who is blocked for this child. Review the child's pickup list.",
      bodyAr: "رُفض تسليم لأن الاسم المُدخل يطابق ولي أمر محظورًا على هذا الطفل. راجع قائمة الاستلام الخاصة بالطفل.",
      type: "WARNING",
      link: "/admin/transport",
    })),
  })
}
