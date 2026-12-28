// Admin decision on a parent permission request (PENDING -> APPROVED | REJECTED).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { isParentBlockedForStudent } from "@/lib/portal"

const patchSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  decisionNote: z.string().trim().max(300).optional().or(z.literal("")),
})

/** PATCH /api/v1/permission-requests/[id] — admin-family only (students:update). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:update")
    if (isGuardFailure(g)) return g.response

    const body = patchSchema.parse(await req.json())
    const { id } = await ctx.params

    const request = await db.permissionRequest.findUnique({ where: { id } })
    if (!request) return fail("NOT_FOUND", "Permission request not found", 404)
    if (request.status !== "PENDING") {
      return fail("CONFLICT", "Already decided", 409)
    }

    const updated = await db.permissionRequest.update({
      where: { id },
      data: {
        status: body.status,
        decisionNote: body.decisionNote || null,
        decidedById: g.session.sub,
        decidedAt: new Date(),
      },
    })

    // S6.2: the staff decision always happens; a guardian blocked from that
    // child simply hears nothing about it.
    if (!(await isParentBlockedForStudent(request.requestedById, request.studentId))) {
      await db.notification.create({
        data: {
          userId: request.requestedById,
          title: `Permission request ${body.status}`,
          titleAr: "قرار طلب الإذن",
          body: body.decisionNote || body.status,
          type: "INFO",
          link: "/portal",
        },
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "PermissionRequest",
      entityId: id,
      meta: { from: request.status, to: body.status },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, status: updated.status })
  })
}
