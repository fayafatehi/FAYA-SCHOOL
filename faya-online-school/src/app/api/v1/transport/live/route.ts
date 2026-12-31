// FUT-10 batch 1: where are the buses now?
//
// GET /api/v1/transport/live
//   Role-scoped, one shape for everyone:
//     - staff holding transport:read → every ACTIVE vehicle of the school
//       with its latest ping (or null — an honest OFFLINE, not a fake 0)
//     - PARENT → only the vehicles of the routes their children ride
//     - STUDENT → only the vehicle of their own route
//   Positions come only from real device pings; staleness is the documented
//   ladder (pingFreshness). No map tiles, no invented interpolation.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPermission } from "@/lib/rbac"
import { getParentChildren } from "@/lib/portal"
import { pingFreshness } from "@/lib/transport-tracking"

const VEHICLE_SELECT = { id: true, plateNo: true, model: true, driverName: true, isActive: true } as const

interface LiveVehicle {
  vehicleId: string
  plateNo: string
  model: string | null
  driverName: string | null
  isActive: boolean
  routes: string[]
  freshness: "LIVE" | "STALE" | "OFFLINE" | null
  lat: number | null
  lng: number | null
  speedKmh: number | null
  headingDeg: number | null
  recordedAt: string | null
}

/** Attaches the latest ping of a vehicle to one row of the answer. */
async function withLatestPing(vehicle: { vehicleId: string; plateNo: string; model: string | null; driverName: string | null; isActive: boolean; routes: string[] }, now: Date): Promise<LiveVehicle> {
  const latest = await db.vehicleLocationPing.findFirst({
    where: { vehicleId: vehicle.vehicleId },
    orderBy: { recordedAt: "desc" },
    select: { lat: true, lng: true, speedKmh: true, headingDeg: true, recordedAt: true },
  })
  return {
    ...vehicle,
    freshness: latest ? pingFreshness(latest.recordedAt, now) : null,
    lat: latest?.lat ?? null,
    lng: latest?.lng ?? null,
    speedKmh: latest?.speedKmh ?? null,
    headingDeg: latest?.headingDeg ?? null,
    recordedAt: latest ? latest.recordedAt.toISOString() : null,
  }
}

/** GET /api/v1/transport/live */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const userId = g.session.sub
    const now = new Date()

    const routeNames = (routes: { name: string; nameAr: string | null }[]) => routes.map((r) => r.name)

    // Staff: the school's fleet.
    if (!roles.includes("STUDENT") && !roles.includes("PARENT")) {
      if (!hasPermission(g.session.perms, "transport:read")) {
        return fail("FORBIDDEN", "Insufficient permissions", 403)
      }
      const vehicles = await db.vehicle.findMany({
        where: { isActive: true },
        orderBy: { plateNo: "asc" },
        select: { ...VEHICLE_SELECT, routes: { select: { name: true, nameAr: true } } },
      })
      const live = await Promise.all(vehicles.map((v) => withLatestPing({ vehicleId: v.id, plateNo: v.plateNo, model: v.model, driverName: v.driverName, isActive: v.isActive, routes: routeNames(v.routes) }, now)))
      return ok({ role: "STAFF", generatedAt: now.toISOString(), vehicles: live })
    }

    // Family: only the vehicle their route rides. A student or parent reads
    // their own children's buses — the scoping comes from the assignments,
    // never from ids in the request.
    const assignments = await db.studentTransport.findMany({
      where: roles.includes("STUDENT")
        ? { student: { userId } }
        : { studentId: { in: (await getParentChildren(userId)).map((c) => c.studentId) } },
      select: {
        stopName: true,
        route: { select: { name: true, nameAr: true, vehicle: { select: { ...VEHICLE_SELECT, routes: { select: { name: true, nameAr: true } } } } } },
      },
    })

    const byVehicle = new Map<string, LiveVehicle & { stops: string[] }>()
    for (const a of assignments) {
      const v = a.route.vehicle
      if (!v) continue
      const cur = byVehicle.get(v.id) ?? {
        vehicleId: v.id,
        plateNo: v.plateNo,
        model: v.model,
        driverName: v.driverName,
        isActive: v.isActive,
        routes: routeNames(v.routes),
        stops: [] as string[],
        freshness: null,
        lat: null,
        lng: null,
        speedKmh: null,
        headingDeg: null,
        recordedAt: null,
      }
      if (a.stopName) cur.stops.push(a.stopName)
      byVehicle.set(v.id, cur)
    }

    const live = await Promise.all(
      [...byVehicle.values()].map(async (row) => {
        const { stops, ...vehicle } = row
        const full = await withLatestPing(vehicle, now)
        return { ...full, stops }
      })
    )
    return ok({ role: roles.includes("STUDENT") ? "STUDENT" : "PARENT", generatedAt: now.toISOString(), vehicles: live })
  })
}
