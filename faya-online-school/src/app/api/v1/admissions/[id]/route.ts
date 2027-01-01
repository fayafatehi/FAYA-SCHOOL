import { z } from "zod"

import { db } from "@/lib/prisma"
import { freeSeatsOfGrade } from "@/lib/class-seats"
import { staffHasPermission } from "@/lib/student-access"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { transitionError, isAdmissionStatus } from "@/lib/admissions-state"

const patchSchema = z.object({
  status: z.string(),
  reviewNotes: z.string().trim().max(500).optional().or(z.literal("")),
  // T2: somebody with classes:manage may approve over the grade's seats.
  overCapacity: z.boolean().optional(),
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

    // T2: APPROVED takes a seat of the grade — when the grade has none, the
    // screen offers the waiting list. The seat math is read again from the
    // database; the browser's word is never used. overCapacity (classes:manage)
    // may fill the last seat anyway.
    let waitingSince: Date | null = application.waitingSince
    if (body.status === "WAITING") waitingSince = application.waitingSince ?? new Date()
    if (body.status !== "WAITING") waitingSince = null

    if (body.status === "APPROVED" && application.targetGradeLevelId) {
      const seats = await freeSeatsOfGrade(db, application.targetGradeLevelId)
      if (seats.free <= 0) {
        const canOver = staffHasPermission(g.session.roles, "classes:manage")
        if (!canOver || !body.overCapacity) {
          return fail("GRADE_FULL", "The grade has no free seat", 409, {
            capacity: seats.capacity,
            enrolled: seats.enrolled,
            approvedWaiting: seats.approvedWaiting,
            free: seats.free,
            canOverCapacity: canOver,
          })
        }
      }
    }

    const updated = await db.admissionApplication.update({
      where: { id },
      data: {
        status: body.status,
        reviewNotes: body.reviewNotes || application.reviewNotes,
        reviewedById: g.session.sub,
        reviewedAt: new Date(),
        decidedAt: ["APPROVED", "REJECTED"].includes(body.status) ? new Date() : application.decidedAt,
        waitingSince,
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
