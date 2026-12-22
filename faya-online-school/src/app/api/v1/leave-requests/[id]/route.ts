import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const decisionSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
})

/** PATCH /api/v1/leave-requests/[id] — approve or reject (hr:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = decisionSchema.parse(await req.json())

    const request = await db.leaveRequest.findUnique({ where: { id }, include: { employee: true } })
    if (!request) return fail("NOT_FOUND", "Leave request not found", 404)
    if (request.status !== "PENDING") {
      return fail("DUPLICATE", `Request already ${request.status.toLowerCase()}`, 409)
    }

    await db.leaveRequest.update({ where: { id }, data: { status: body.status } })

    // Approved leave auto-fills the employee's attendance calendar with LEAVE days.
    if (body.status === "APPROVED") {
      const school = await db.school.findFirst()
      const cursor = new Date(request.startDate)
      cursor.setHours(0, 0, 0, 0)
      const end = new Date(request.endDate)
      end.setHours(0, 0, 0, 0)
      let days = 0
      while (cursor <= end && days < 60) {
        const dow = cursor.getDay()
        if (dow !== 5 && dow !== 6) {
          await db.employeeAttendance.upsert({
            where: { employeeId_date: { employeeId: request.employeeId, date: new Date(cursor) } },
            create: {
              schoolId: request.employee.schoolId,
              employeeId: request.employeeId,
              date: new Date(cursor),
              status: "LEAVE",
              note: "Approved leave",
            },
            update: { status: "LEAVE", note: "Approved leave" },
          })
          days++
        }
        cursor.setDate(cursor.getDate() + 1)
      }
      void school
    }

    await logAudit({
      userId: g.session.sub,
      action: "LEAVE_DECISION",
      entity: "LeaveRequest",
      entityId: id,
      meta: { to: body.status, employeeId: request.employeeId },
      ip: getClientIp(req),
    })

    return ok({ id, status: body.status })
  })
}
