// Fix task 5: a published report card is locked. To correct it, staff issue
// a NEW VERSION with a reason: the gradebook is recalculated, the change is
// applied, and the revision is recorded in the card's version history (the
// previous snapshots stay intact for the audit trail).
// R2: the new version recalculates lines, total, average and rank from the
// current gradebook; a published card without a version first gets its
// present state saved as version 1, then the correction as version 2; the
// card and its version are written in ONE transaction, so a card can never
// change without a version, and two concurrent corrections either queue into
// two versions or one of them gets a clear 409.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { buildSubjectLines, currentRank, currentTotals, newestVersion, snapshotVersion } from "@/lib/report-cards"

const versionSchema = z.object({
  reason: z.string().trim().min(3).max(300),
  // The old comment is kept unless staff send a new one here.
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

    const result = await db.$transaction(
      async (tx) => {
        // A published card that predates versions keeps the state it showed:
        // it is snapshotted first (v1), then the correction lands as v2.
        const existing = await newestVersion(tx, id)
        let versionNumber = existing ? existing.version + 1 : 1
        if (!existing) {
          await snapshotVersion(tx, id, 1, "First publication", {
            lines: await buildSubjectLines(tx, card.studentId, card.termId),
            totalScore: card.totalScore,
            average: card.average,
            rank: card.rank,
            comment: card.comment,
            publishedAt: card.publishedAt,
            createdById: g.session.sub,
          })
          versionNumber = 2
        }

        // The correction recalculates everything from the current gradebook.
        // Only THIS student's card is written.
        const lines = await buildSubjectLines(tx, card.studentId, card.termId)
        const totals = await currentTotals(tx, card.studentId, card.termId)
        const rank = await currentRank(tx, card.studentId, card.termId, card.student.currentClassRoomId)
        const comment = body.comment !== undefined ? body.comment || null : card.comment

        const updated = await tx.reportCard.update({
          where: { id },
          data: {
            totalScore: totals.totalScore,
            average: totals.average,
            rank: rank ?? card.rank,
            comment,
          },
        })

        const version = await snapshotVersion(tx, id, versionNumber, body.reason, {
          lines,
          totalScore: totals.totalScore,
          average: totals.average,
          rank: rank ?? card.rank,
          comment,
          publishedAt: updated.publishedAt,
          createdById: g.session.sub,
        })

        return { version, publishedAt: updated.publishedAt }
      },
      // Concurrent corrections queue on the write lock (SQLite dev, row
      // locks in production); a true tie breaks on the unique (cardId,
      // version) and answers a clear 409 instead of half-applying.
      { maxWait: 10_000, timeout: 30_000 }
    )

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "ReportCard",
      entityId: id,
      meta: { action: "NEW_VERSION", version: result.version.version, reason: body.reason },
      ip: getClientIp(req),
    })

    return ok({ id, version: result.version.version, publishedAt: result.publishedAt })
  })
}
