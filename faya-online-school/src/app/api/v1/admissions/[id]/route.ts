import { z } from "zod"

import { db } from "@/lib/prisma"
import { freeSeatsOfGrade } from "@/lib/class-seats"
import { staffHasPermission } from "@/lib/student-access"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { mayOverfill } from "@/lib/seat-answer"
import { nextReference, RolledBack, undoable } from "@/lib/seq"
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

    if (!isAdmissionStatus(body.status)) return fail("VALIDATION_ERROR", "Unknown status", 422)
    const to = body.status

    // T2: an approval takes a seat of the grade. Counting the seats and
    // approving happen in ONE Serializable transaction, so two people can
    // never both approve the last one. When the grade has no free seat, the
    // screen offers the waiting list; classes:manage may go over the capacity.
    const canOver = staffHasPermission(g.session.roles, "classes:manage")
    const outcome = await undoable(() =>
      nextReference(() =>
        db.$transaction(
          async (tx) => {
            const application = await tx.admissionApplication.findUnique({ where: { id } })
            if (!application) return { refusal: fail("NOT_FOUND", "Application not found", 404) }
            const err = transitionError(application.status, to)
            if (err) return { refusal: fail("INVALID_TRANSITION", err, 409) }

            let over: { capacity: number; taken: number } | null = null
            if (to === "APPROVED" && application.targetGradeLevelId) {
              const seats = await freeSeatsOfGrade(tx, application.targetGradeLevelId)
              if (seats.free <= 0) {
                if (!mayOverfill(g.session.roles, body.overCapacity)) {
                  return { refusal: fail("GRADE_FULL", "The grade has no free seat", 409, { ...seats, canOverCapacity: canOver }) }
                }
                over = { capacity: seats.capacity, taken: seats.enrolled + seats.approvedWaiting + 1 }
              }
            }
            const changed = await tx.admissionApplication.updateMany({
              where: { id, status: application.status },
              data: {
                status: to,
                reviewNotes: body.reviewNotes || application.reviewNotes,
                reviewedById: g.session.sub,
                reviewedAt: new Date(),
                decidedAt: ["APPROVED", "REJECTED"].includes(to) ? new Date() : application.decidedAt,
                waitingSince: to === "WAITING" ? (application.waitingSince ?? new Date()) : null,
              },
            })
            if (changed.count !== 1) throw new RolledBack({ refusal: fail("CONFLICT", "Somebody else changed this application just now", 409) })
            return { from: application.status, over }
          },
          { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
        ),
      ),
    )
    if (outcome.refusal) return outcome.refusal

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "AdmissionApplication",
      entityId: id,
      meta: { from: outcome.from, to, ...(outcome.over ? { overCapacity: outcome.over } : {}) },
      ip: getClientIp(req),
    })

    return ok({ id, status: to })
  })
}
