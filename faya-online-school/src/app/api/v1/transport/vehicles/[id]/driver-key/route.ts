// K5: the school issues (or rotates) a vehicle's DRIVER TABLET key — a
// second, separate key that works the manifest and the handover records
// (the GPS key can only post positions). Only a SHA-256 hash is stored and
// the key EXPIRES after the school's set number of days (Setting
// transport.driverKeyDays, 30 at first); the response shows it ONCE.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { generateKeyPair, driverKeyDays } from "@/lib/transport-tracking"

/** POST /api/v1/transport/vehicles/[id]/driver-key */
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
      return fail("VALIDATION_ERROR", "An inactive vehicle cannot get a driver key", 422)
    }

    const { key, hash } = generateKeyPair()
    const days = await driverKeyDays()
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60_000)
    await db.vehicle.update({ where: { id: vehicle.id }, data: { driverKeyHash: hash, driverKeyExpiresAt: expiresAt } })

    await logAudit({
      userId: g.session.sub,
      action: "TRANSPORT_DRIVER_KEY_ROTATE",
      entity: "Vehicle",
      entityId: vehicle.id,
      meta: { plateNo: vehicle.plateNo, expiresInDays: days },
      ip: getClientIp(req),
    })

    return ok({ vehicleId: vehicle.id, plateNo: vehicle.plateNo, driverKey: key, expiresAt: expiresAt.toISOString(), expiresInDays: days }, 201)
  })
}
