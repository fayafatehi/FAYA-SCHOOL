import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const assignSchema = z.object({
  studentId: z.string().min(1),
  routeId: z.string().min(1),
  stopName: z.string().trim().max(100).optional(),
  feeAmount: z.number().min(0).max(10000000).default(0),
})

/** GET /api/v1/transport/assignments?routeId — student route assignments. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const url = new URL(req.url)
    const routeId = url.searchParams.get("routeId") ?? undefined

    const rows = await db.studentTransport.findMany({
      where: { route: { schoolId: school.id }, routeId },
      orderBy: { student: { fullName: "asc" } },
      include: {
        student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } },
        route: { select: { id: true, name: true, nameAr: true, vehicle: { select: { plateNo: true } } } },
      },
    })

    return ok({
      items: rows.map((a) => ({
        id: a.id,
        studentId: a.studentId,
        routeId: a.routeId,
        stopName: a.stopName,
        feeAmount: a.feeAmount,
        student: a.student,
        route: {
          id: a.route.id,
          name: a.route.name,
          nameAr: a.route.nameAr,
          vehiclePlate: a.route.vehicle?.plateNo ?? null,
        },
      })),
    })
  })
}

/**
 * POST /api/v1/transport/assignments — assign a student to a route.
 * A student can only sit on one route (@@unique([studentId])), so assigning an
 * already-assigned student MOVES them to the new route (upsert).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "transport:manage")
    if (isGuardFailure(g)) return g.response

    const body = assignSchema.parse(await req.json())

    const student = await db.student.findUnique({ where: { id: body.studentId } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const route = await db.transportRoute.findUnique({ where: { id: body.routeId } })
    if (!route) return fail("NOT_FOUND", "Route not found", 404)

    const existing = await db.studentTransport.findUnique({ where: { studentId: body.studentId } })
    const moved = !!existing && existing.routeId !== body.routeId

    const assignment = await db.studentTransport.upsert({
      where: { studentId: body.studentId },
      create: {
        studentId: body.studentId,
        routeId: body.routeId,
        stopName: body.stopName || null,
        feeAmount: body.feeAmount,
      },
      update: {
        routeId: body.routeId,
        stopName: body.stopName || null,
        feeAmount: body.feeAmount,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "StudentTransport",
      entityId: assignment.id,
      meta: { studentId: body.studentId, routeId: body.routeId, feeAmount: body.feeAmount, moved },
      ip: getClientIp(req),
    })

    return ok({ id: assignment.id, moved }, existing ? 200 : 201)
  })
}
