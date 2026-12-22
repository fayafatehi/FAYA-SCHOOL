import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const applySchema = z.object({
  type: z.enum(["ANNUAL", "SICK", "UNPAID", "MATERNITY", "EMERGENCY"]).default("ANNUAL"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().max(300).optional().or(z.literal("")),
})

/** GET /api/v1/leave-requests — own requests for staff, all for hr:read. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url, 20)
    const status = url.searchParams.get("status") ?? ""

    const canSeeAll = g.session.perms.includes("*") || g.session.perms.includes("hr:read")
    const me = await db.employee.findUnique({ where: { userId: g.session.sub } })
    if (!canSeeAll && !me) return fail("FORBIDDEN", "No employee profile linked", 403)

    const where = {
      status: status || undefined,
      ...(canSeeAll ? {} : { employeeId: me!.id }),
    }

    const [total, rows] = await Promise.all([
      db.leaveRequest.count({ where }),
      db.leaveRequest.findMany({
        where,
        orderBy: { startDate: "desc" },
        skip: p.skip,
        take: p.take,
        include: {
          employee: { select: { fullName: true, fullNameAr: true, employeeNo: true, position: true } },
        },
      }),
    ])

    return ok({
      meta: listMeta(total, p),
      canApprove: canSeeAll,
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        startDate: r.startDate,
        endDate: r.endDate,
        reason: r.reason,
        status: r.status,
        employee: {
          id: r.employeeId,
          fullName: r.employee.fullName,
          fullNameAr: r.employee.fullNameAr,
          employeeNo: r.employee.employeeNo,
          position: r.employee.position,
        },
      })),
    })
  })
}

/** POST /api/v1/leave-requests — employee applies for leave. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const body = applySchema.parse(await req.json())

    const me = await db.employee.findUnique({ where: { userId: g.session.sub } })
    if (!me) return fail("FORBIDDEN", "No employee profile linked", 403)

    const start = new Date(`${body.startDate}T00:00:00`)
    const end = new Date(`${body.endDate}T00:00:00`)
    if (end < start) return fail("VALIDATION_ERROR", "End date must be on or after start date", 422)
    const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1
    if (days > 60) return fail("VALIDATION_ERROR", "Leave longer than 60 days requires HR assistance", 422)

    const request = await db.leaveRequest.create({
      data: {
        employeeId: me.id,
        type: body.type,
        startDate: start,
        endDate: end,
        reason: body.reason || null,
        status: "PENDING",
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "LeaveRequest",
      entityId: request.id,
      meta: { type: body.type, days },
      ip: getClientIp(req),
    })

    return ok({ id: request.id }, 201)
  })
}
