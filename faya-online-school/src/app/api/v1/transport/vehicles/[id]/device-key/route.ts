// K5: the school issues (or rotates) a vehicle's GPS DEVICE key and, on a
// second endpoint, the DRIVER TABLET key. Only a SHA-256 hash of each key is
// stored; the full key is shown ONCE in the response — never listed again.
// Rotating replaces the old key at once (the device stops reporting until
// the new key is entered — the UI asks before rotating). Both keys can be
// switched off by clearing them (a separate endpoint action); the driver key
// expires after the school's set number of days.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { generateKeyPair } from "@/lib/transport-tracking"

/** POST /api/v1/transport/vehicles/[id]/device-key — the GPS device key. */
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

    const { key, hash } = generateKeyPair()
    await db.vehicle.update({ where: { id: vehicle.id }, data: { deviceKeyHash: hash } })

    await logAudit({
      userId: g.session.sub,
      action: "TRANSPORT_DEVICE_KEY_ROTATE",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: vehicle.plateNo, kind: "GPS" },
      ip: getClientIp(req),
    })

    // Shown once: the response is the only place the full key ever appears.
    return ok({ vehicleId: vehicle.id, plateNo: vehicle.plateNo, deviceKey: key }, 201)
  })
}
