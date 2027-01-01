import { z } from "zod"

import { db } from "@/lib/prisma"
import { putChildInClass, ClassFullError, ClassNotAvailableError } from "@/lib/class-seats"
import { nextReference } from "@/lib/seq"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

// External transfer / withdrawal / graduation / re-activation with record retention.
const statusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "WITHDRAWN", "GRADUATED", "TRANSFERRED"]),
  // T2: somebody with classes:manage may take a seat over capacity.
  overCapacity: z.boolean().optional(),
  leavingReason: z.string().trim().max(200).optional().or(z.literal("")),
  leavingNote: z.string().trim().max(500).optional().or(z.literal("")),
})

const ALLOWED = new Set(["ACTIVE", "SUSPENDED", "WITHDRAWN", "GRADUATED", "TRANSFERRED"])

/** PATCH /api/v1/students/[id]/status — lifecycle changes that keep all records. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = statusSchema.parse(await req.json())

    const student = await db.student.findUnique({ where: { id } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    if (!ALLOWED.has(student.status) || !ALLOWED.has(body.status)) {
      return fail("VALIDATION_ERROR", "Unknown status", 422)
    }
    if (student.status === body.status) {
      return fail("DUPLICATE", "Student is already in this status", 409)
    }

    const leaving = body.status !== "ACTIVE" && body.status !== "SUSPENDED"
    const data: Record<string, unknown> = {
      status: body.status,
      leavingReason: body.leavingReason || (leaving ? student.leavingReason : null),
      leavingNote: body.leavingNote || (leaving ? student.leavingNote : null),
      leftAt: leaving ? new Date() : null,
      // Retention: keep class history; only detach from the *current* roster.
      currentClassRoomId: leaving ? null : student.currentClassRoomId,
    }

    if (leaving) {
      await db.enrollment.updateMany({
        where: { studentId: id, status: "ACTIVE" },
        data: { status: body.status === "GRADUATED" ? "GRADUATED" : "WITHDRAWN" },
      })
    }

    // T2: coming back to ACTIVE goes through the ONE function — the class
    // must have a free seat (the withdrawn child had freed it, unless
    // somebody took it).
    if (body.status === "ACTIVE" && student.currentClassRoomId) {
      const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })
      if (!activeYear) return fail("VALIDATION_ERROR", "No active school year — make one under Academic years first", 422)
      try {
        await nextReference(async () => {
          return db.$transaction(
            async (tx) => {
              await tx.student.update({ where: { id }, data })
              await putChildInClass(tx, { studentId: id, classRoomId: student.currentClassRoomId!, academicYearId: activeYear.id, overCapacity: body.overCapacity })
            },
            { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
          )
        })
      } catch (err) {
        if (err instanceof ClassFullError) {
          return fail("CLASS_FULL", "The class is full", 409, { capacity: err.info.capacity, taken: err.info.taken })
        }
        if (err instanceof ClassNotAvailableError) {
          return fail("VALIDATION_ERROR", err.reason === "OTHER_YEAR" ? "The class belongs to another school year" : err.reason === "INACTIVE" ? "The class is not active" : "Class not found", 422)
        }
        throw err
      }

      await logAudit({
        userId: g.session.sub,
        action: "STATUS_CHANGE",
        entity: "Student",
        entityId: id,
        meta: { from: student.status, to: body.status, reason: body.leavingReason ?? null, overCapacity: body.overCapacity ?? false },
        ip: getClientIp(req),
      })
      return ok({ id, status: body.status })
    }

    await db.student.update({ where: { id }, data })

    await logAudit({
      userId: g.session.sub,
      action: "STATUS_CHANGE",
      entity: "Student",
      entityId: id,
      meta: { from: student.status, to: body.status, reason: body.leavingReason ?? null },
      ip: getClientIp(req),
    })

    return ok({ id, status: body.status })
  })
}
