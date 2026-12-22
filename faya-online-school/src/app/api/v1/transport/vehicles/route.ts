import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const vehicleSchema = z.object({
  plateNo: z.string().trim().min(1).max(20),
  model: z.string().trim().max(60).optional(),
  capacity: z.number().int().min(1).max(100).default(30),
  driverName: z.string().trim().max(80).optional(),
  driverPhone: z.string().trim().max(30).optional(),
})

/** GET /api/v1/transport/vehicles — vehicle fleet with route counts. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const rows = await db.vehicle.findMany({
      where: { schoolId: school.id },
      orderBy: { plateNo: "asc" },
      include: { _count: { select: { routes: true } } },
    })

    return ok({
      items: rows.map((v) => ({
        id: v.id,
        plateNo: v.plateNo,
        model: v.model,
        capacity: v.capacity,
        driverName: v.driverName,
        driverPhone: v.driverPhone,
        isActive: v.isActive,
        routeCount: v._count.routes,
      })),
    })
  })
}

/** POST /api/v1/transport/vehicles — register a vehicle (transport:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response

    const body = vehicleSchema.parse(await req.json())

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const vehicle = await db.vehicle.create({
      data: {
        schoolId: school.id,
        plateNo: body.plateNo,
        model: body.model || null,
        capacity: body.capacity,
        driverName: body.driverName || null,
        driverPhone: body.driverPhone || null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: body.plateNo, capacity: body.capacity },
      ip: getClientIp(req),
    })

    return ok({ id: vehicle.id }, 201)
  })
}
