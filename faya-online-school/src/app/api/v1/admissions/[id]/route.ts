import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { transitionError, isAdmissionStatus } from "@/lib/admissions-state"

const patchSchema = z.object({
  status: z.string(),
  reviewNotes: z.string().trim().max(500).optional().or(z.literal("")),
})

/** PATCH /api/v1/admissions/[id] — move an application through its lifecycle. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "admissions:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = patchSchema.parse(await req.json())

    const application = await db.admissionApplication.findUnique({ where: { id } })
    if (!application) return fail("NOT_FOUND", "Application not found", 404)

    const err = transitionError(application.status, body.status)
    if (err) return fail("INVALID_TRANSITION", err, 409)
    if (!isAdmissionStatus(body.status)) return fail("VALIDATION_ERROR", "Unknown status", 422)

    const updated = await db.admissionApplication.update({
      where: { id },
      data: {
        status: body.status,
        reviewNotes: body.reviewNotes || application.reviewNotes,
        reviewedById: g.session.sub,
        reviewedAt: new Date(),
        decidedAt: ["APPROVED", "REJECTED"].includes(body.status) ? new Date() : application.decidedAt,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "AdmissionApplication",
      entityId: id,
      meta: { from: application.status, to: body.status },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, status: updated.status })
  })
}
