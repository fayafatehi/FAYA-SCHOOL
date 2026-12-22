import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { routeUtilization } from "@/lib/transport"

/** GET /api/v1/transport/summary — fleet stats, per-route utilization and fee totals. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const [activeVehicles, routeRows, studentsAssigned, fees] = await Promise.all([
      db.vehicle.count({ where: { schoolId: school.id, isActive: true } }),
      db.transportRoute.findMany({
        where: { schoolId: school.id },
        orderBy: { name: "asc" },
        include: {
          vehicle: { select: { plateNo: true, capacity: true } },
          _count: { select: { students: true } },
        },
      }),
      db.studentTransport.count({ where: { route: { schoolId: school.id } } }),
      db.studentTransport.aggregate({ where: { route: { schoolId: school.id } }, _sum: { feeAmount: true } }),
    ])

    return ok({
      vehicles: activeVehicles,
      routes: routeRows.map((r) => ({
        id: r.id,
        name: r.name,
        nameAr: r.nameAr,
        vehiclePlate: r.vehicle?.plateNo ?? null,
        capacity: r.vehicle?.capacity ?? 0,
        assigned: r._count.students,
        utilization: routeUtilization({ capacity: r.vehicle?.capacity ?? 0, assigned: r._count.students }),
      })),
      studentsAssigned,
      totalFeeMonthly: fees._sum.feeAmount ?? 0,
    })
  })
}
