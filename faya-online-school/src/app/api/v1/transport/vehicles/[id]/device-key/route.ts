// FUT-10 batch 1: the school issues (or rotates) a vehicle's GPS device key.
//
// POST /api/v1/transport/vehicles/[id]/device-key
//   transport:manage only, audit-logged. The key is shown ONCE in the
//   response — the database stores it (the device must present it on every
//   ping) but it is never listed again anywhere; rotate to retire a stolen
//   key. Generating for an inactive vehicle is refused.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { generateDeviceKey } from "@/lib/transport-tracking"

/** POST /api/v1/transport/vehicles/[id]/device-key */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response

    const { id } = await ctx.params
    const vehicle = await db.vehicle.findUnique({ where: { id }, select: { id: true, plateNo: true, isActive: true } })
    if (!vehicle) {
      return fail("NOT_FOUND", "Vehicle not found", 404)
    }
    if (!vehicle.isActive) {
      return fail("VALIDATION_ERROR", "An inactive vehicle cannot get a device key", 422)
    }

    const deviceKey = generateDeviceKey()
    await db.vehicle.update({ where: { id: vehicle.id }, data: { deviceKey } })

    await logAudit({
      userId: g.session.sub,
      action: "TRANSPORT_DEVICE_KEY_ROTATE",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: vehicle.plateNo },
      ip: getClientIp(req),
    })

    // Shown once: the response is the only place the full key ever appears.
    return ok({ vehicleId: vehicle.id, plateNo: vehicle.plateNo, deviceKey }, 201)
  })
}
