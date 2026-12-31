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
import { pingFreshness, tripForMoment, TripWindows } from "@/lib/transport-tracking"
import { staffHasPermission } from "@/lib/student-access"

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

    // K5: the STAFF side is decided by the STAFF roles only
    // (staffHasPermission) — a staff member who is also a parent gets the
    // staff fleet; everybody else gets the family view of their own
    // children, and an inactive bus never reaches a family.
    if (staffHasPermission(roles, "transport:read")) {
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

    // Family: only the vehicle of a route their ACTIVE child rides — the
    // scoping comes from the assignments, never from ids in the request.
    // K5: a child who has left (WITHDRAWN, GRADUATED, TRANSFERRED) is not
    // counted, and a vehicle with isActive=false never reaches a family.
    const assignments = await db.studentTransport.findMany({
      where: roles.includes("STUDENT")
        ? { student: { userId, status: "ACTIVE" } }
        : { studentId: { in: (await getParentChildren(userId)).map((c) => c.studentId) }, student: { status: "ACTIVE" } },
      select: {
        stopName: true,
        route: {
          select: {
            name: true,
            nameAr: true,
            stops: true,
            tripStartMorning: true,
            tripEndMorning: true,
            tripStartAfternoon: true,
            tripEndAfternoon: true,
            vehicle: { select: { ...VEHICLE_SELECT, routes: { select: { name: true, nameAr: true } } } },
          },
        },
      },
    })

    const school = await db.school.findFirst({ select: { timezone: true } })
    const timezone = school?.timezone ?? "Asia/Aden"

    const byVehicle = new Map<string, LiveVehicle & { stops: string[]; tripWindows: TripWindows; stopsRaw: string }>()
    for (const a of assignments) {
      const v = a.route.vehicle
      // An inactive vehicle is hidden from families entirely.
      if (!v || !v.isActive) continue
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
        tripWindows: {
          morning: a.route.tripStartMorning && a.route.tripEndMorning ? [a.route.tripStartMorning, a.route.tripEndMorning] : null,
          afternoon: a.route.tripStartAfternoon && a.route.tripEndAfternoon ? [a.route.tripStartAfternoon, a.route.tripEndAfternoon] : null,
        } as TripWindows,
        stopsRaw: a.route.stops ?? "[]",
      }
      if (a.stopName) cur.stops.push(a.stopName)
      byVehicle.set(v.id, cur)
    }

    const live = await Promise.all(
      [...byVehicle.values()].map(async (row) => {
        const { stops, tripWindows, stopsRaw, ...vehicle } = row
        const full = await withLatestPing(vehicle, now)
        // K5: a family sees the position ONLY during a trip of their child's
        // route and at most 15 minutes old — otherwise the answer says "not
        // on a trip now" and carries NO coordinates at all.
        const trip = tripForMoment(now, tripWindows, timezone)
        const onTrip = trip !== null && full.recordedAt !== null && now.getTime() - new Date(full.recordedAt).getTime() <= 15 * 60_000
        if (!onTrip) {
          return {
            ...full,
            trip: null,
            onTrip: false,
            tripNote: trip === null ? "not on a trip now" : "the bus was last heard from a while ago",
            lat: null,
            lng: null,
            speedKmh: null,
            headingDeg: null,
            stops,
          }
        }
        // K5: the nearest stop NAME instead of raw numbers, when the route's
        // stops carry positions (a stops JSON of {name, lat, lng} entries);
        // without positions the answer keeps the coordinates.
        const nearestStop = nearestStopName(stopsRaw, full.lat, full.lng)
        return {
          ...full,
          trip,
          onTrip: true,
          tripNote: null,
          nearestStop,
          stops,
        }
      })
    )
    return ok({ role: roles.includes("STUDENT") ? "STUDENT" : "PARENT", generatedAt: now.toISOString(), vehicles: live })
  })
}

/** K5: the nearest stop by name, when the route's stops carry positions (a
 *  JSON array of {name, lat?, lng?}); null keeps the raw coordinates path. */
function nearestStopName(stopsJson: string, lat: number | null, lng: number | null): string | null {
  if (lat === null || lng === null) return null
  try {
    const parsed: unknown = JSON.parse(stopsJson)
    if (!Array.isArray(parsed)) return null
    let best: { name: string; distance: number } | null = null
    for (const s of parsed) {
      const entry = s as { name?: unknown; lat?: unknown; lng?: unknown }
      if (typeof entry.name !== "string" || typeof entry.lat !== "number" || typeof entry.lng !== "number") continue
      const dLat = (entry.lat - lat) * 111.32
      const dLng = (entry.lng - lng) * 111.32 * Math.cos((entry.lat * Math.PI) / 180)
      const distance = Math.sqrt(dLat * dLat + dLng * dLng)
      if (!best || distance < best.distance) best = { name: entry.name, distance }
    }
    return best?.name ?? null
  } catch {
    return null
  }
}
