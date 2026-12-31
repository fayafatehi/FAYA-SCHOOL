import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  plateNo: z.string().trim().min(1).max(20).optional(),
  model: z.string().trim().max(60).nullable().optional(),
  capacity: z.number().int().min(1).max(100).optional(),
  driverName: z.string().trim().max(80).nullable().optional(),
  driverPhone: z.string().trim().max(30).nullable().optional(),
})

/** PATCH /api/v1/transport/vehicles/[id] — partial update (transport:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const vehicle = await db.vehicle.findUnique({ where: { id } })
    if (!vehicle) return fail("NOT_FOUND", "Vehicle not found", 404)

    const body = patchSchema.parse(await req.json())

    const updated = await db.vehicle.update({
      where: { id },
      data: {
        plateNo: body.plateNo ?? undefined,
        model: body.model !== undefined ? body.model || null : undefined,
        capacity: body.capacity ?? undefined,
        driverName: body.driverName !== undefined ? body.driverName || null : undefined,
        driverPhone: body.driverPhone !== undefined ? body.driverPhone || null : undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Vehicle",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/transport/vehicles/[id] — refused while routes reference it. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const vehicle = await db.vehicle.findUnique({ where: { id } })
    if (!vehicle) return fail("NOT_FOUND", "Vehicle not found", 404)

    const routeCount = await db.transportRoute.count({ where: { vehicleId: id } })
    if (routeCount > 0) return fail("IN_USE", "Vehicle has routes", 409)

    // FUT-10: the signature record outlives the device — a vehicle they were
    // captured on cannot quietly vanish.
    const handoverCount = await db.transportHandoverSignature.count({ where: { vehicleId: id } })
    if (handoverCount > 0) return fail("IN_USE", "Vehicle has recorded handover signatures", 409)

    await db.vehicle.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Vehicle",
      entityId: id,
      meta: { plateNo: vehicle.plateNo },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
