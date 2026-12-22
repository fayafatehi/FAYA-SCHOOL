import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const routeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameAr: z.string().trim().max(100).optional(),
  vehicleId: z.string().min(1).optional(),
  stops: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
})

/** GET /api/v1/transport/routes — routes with vehicle info and assignment counts. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const rows = await db.transportRoute.findMany({
      where: { schoolId: school.id },
      orderBy: { name: "asc" },
      include: {
        vehicle: { select: { id: true, plateNo: true, model: true, capacity: true } },
        _count: { select: { students: true } },
      },
    })

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        nameAr: r.nameAr,
        stops: r.stops,
        vehicleId: r.vehicleId,
        vehicle: r.vehicle
          ? { id: r.vehicle.id, plateNo: r.vehicle.plateNo, model: r.vehicle.model, capacity: r.vehicle.capacity }
          : null,
        assignedCount: r._count.students,
      })),
    })
  })
}

/** POST /api/v1/transport/routes — create a route (transport:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response

    const body = routeSchema.parse(await req.json())

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    if (body.vehicleId) {
      const vehicle = await db.vehicle.findUnique({ where: { id: body.vehicleId } })
      if (!vehicle) return fail("NOT_FOUND", "Vehicle not found", 404)
    }

    const stops = body.stops ? [...new Set(body.stops.filter((s) => s.length > 0))].slice(0, 30) : []

    const route = await db.transportRoute.create({
      data: {
        schoolId: school.id,
        name: body.name,
        nameAr: body.nameAr || null,
        vehicleId: body.vehicleId || null,
        stops: stops.length > 0 ? JSON.stringify(stops) : null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "TransportRoute",
      entityId: route.id,
      meta: { name: body.name, vehicleId: body.vehicleId ?? null, stopCount: stops.length },
      ip: getClientIp(req),
    })

    return ok({ id: route.id }, 201)
  })
}
