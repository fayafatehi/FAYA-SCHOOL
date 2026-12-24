// Fix task 5: a published report card is locked. To correct it, staff issue
// a NEW VERSION with a reason: the current state is superseded, the change
// is applied, and the revision is recorded in the card's version history
// (the previous snapshots stay intact for the audit trail).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"

const versionSchema = z.object({
  reason: z.string().trim().min(3).max(300),
  comment: z.string().trim().max(1000).nullable().optional(),
})

/** POST /api/v1/report-cards/[id]/versions — issue a new version with a reason. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const card = await db.reportCard.findUnique({
      where: { id },
      include: { student: { select: { id: true, currentClassRoomId: true } } },
    })
    if (!card) return fail("NOT_FOUND", "Report card not found", 404)

    // grades:manage is also held by TEACHER — scope them to their classes.
    if (!hasPortalAdminRole(g.session.roles)) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const classRoomId = card.student.currentClassRoomId
      if (!classRoomId || !classIds.includes(classRoomId)) {
        return fail("FORBIDDEN", "Student is not in one of your classes", 403)
      }
    }

    if (!card.publishedAt) {
      return fail("VALIDATION_ERROR", "Unpublished cards can be edited directly — no version needed", 422)
    }

    const body = versionSchema.parse(await req.json())
    const version = (await db.reportCardVersion.count({ where: { cardId: id } })) + 1

    const updated = await db.reportCard.update({
      where: { id },
      data: {
        comment: body.comment !== undefined ? body.comment || null : undefined,
      },
    })

    await db.reportCardVersion.create({
      data: {
        cardId: id,
        version,
        reason: body.reason,
        totalScore: updated.totalScore,
        average: updated.average,
        rank: updated.rank,
        comment: updated.comment,
        publishedAt: updated.publishedAt,
        createdById: g.session.sub,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "ReportCard",
      entityId: id,
      meta: { action: "NEW_VERSION", version, reason: body.reason },
      ip: getClientIp(req),
    })

    return ok({ id, version, publishedAt: updated.publishedAt })
  })
}
