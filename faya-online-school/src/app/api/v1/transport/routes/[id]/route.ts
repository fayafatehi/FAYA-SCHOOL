import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { validateTripTimes } from "@/lib/transport-tracking"

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  nameAr: z.string().trim().max(100).nullable().optional(),
  vehicleId: z.string().min(1).nullable().optional(),
  stops: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  // L4.2: the trip windows (HH:MM) — validated together; null clears.
  tripStartMorning: z.string().trim().max(5).nullable().optional(),
  tripEndMorning: z.string().trim().max(5).nullable().optional(),
  tripStartAfternoon: z.string().trim().max(5).nullable().optional(),
  tripEndAfternoon: z.string().trim().max(5).nullable().optional(),
})

/** PATCH /api/v1/transport/routes/[id] — partial update (transport:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const route = await db.transportRoute.findUnique({ where: { id } })
    if (!route) return fail("NOT_FOUND", "Route not found", 404)

    const body = patchSchema.parse(await req.json())

    if (body.vehicleId) {
      const vehicle = await db.vehicle.findUnique({ where: { id: body.vehicleId } })
      if (!vehicle) return fail("NOT_FOUND", "Vehicle not found", 404)
    }

    const stops = body.stops ? [...new Set(body.stops.filter((s) => s.length > 0))].slice(0, 30) : undefined

    // L4.2: validate against the values THIS request leaves in force — a
    // partial patch of one window still checks the whole pair.
    const merged = {
      tripStartMorning: body.tripStartMorning !== undefined ? body.tripStartMorning : route.tripStartMorning,
      tripEndMorning: body.tripEndMorning !== undefined ? body.tripEndMorning : route.tripEndMorning,
      tripStartAfternoon: body.tripStartAfternoon !== undefined ? body.tripStartAfternoon : route.tripStartAfternoon,
      tripEndAfternoon: body.tripEndAfternoon !== undefined ? body.tripEndAfternoon : route.tripEndAfternoon,
    }
    const times = validateTripTimes(merged)
    if (!times.ok) {
      return fail("VALIDATION_ERROR", times.error, 422)
    }

    const updated = await db.transportRoute.update({
      where: { id },
      data: {
        name: body.name ?? undefined,
        nameAr: body.nameAr !== undefined ? body.nameAr || null : undefined,
        vehicleId: body.vehicleId !== undefined ? body.vehicleId || null : undefined,
        stops: stops !== undefined ? (stops.length > 0 ? JSON.stringify(stops) : null) : undefined,
        tripStartMorning: body.tripStartMorning !== undefined ? times.value.tripStartMorning : undefined,
        tripEndMorning: body.tripEndMorning !== undefined ? times.value.tripEndMorning : undefined,
        tripStartAfternoon: body.tripStartAfternoon !== undefined ? times.value.tripStartAfternoon : undefined,
        tripEndAfternoon: body.tripEndAfternoon !== undefined ? times.value.tripEndAfternoon : undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "TransportRoute",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/transport/routes/[id] — refused while students are assigned. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const route = await db.transportRoute.findUnique({ where: { id } })
    if (!route) return fail("NOT_FOUND", "Route not found", 404)

    const studentCount = await db.studentTransport.count({ where: { routeId: id } })
    if (studentCount > 0) return fail("IN_USE", "Route has students assigned", 409)

    // FUT-10: signatures are the record of a handover — a route they were
    // captured on cannot quietly vanish.
    const handoverCount = await db.transportHandoverSignature.count({ where: { routeId: id } })
    if (handoverCount > 0) return fail("IN_USE", "Route has recorded handover signatures", 409)

    await db.transportRoute.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "TransportRoute",
      entityId: id,
      meta: { name: route.name },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
