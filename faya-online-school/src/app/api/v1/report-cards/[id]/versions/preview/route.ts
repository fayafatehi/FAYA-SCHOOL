// R2: what staff see before confirming a correction — the values the
// published card shows now (its newest version) beside what the new version
// would record, recalculated from the current gradebook. Nothing is written.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { buildSubjectLines, currentRank, currentTotals, newestVersion, parseVersionLines, type CardLine } from "@/lib/report-cards"

/** GET /api/v1/report-cards/[id]/versions/preview — old vs new for the dialog. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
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

    const latest = await newestVersion(db, id)
    const oldLines = latest ? parseVersionLines(latest.lines) : null
    const old: {
      version: number | null
      lines: CardLine[] | null
      totalScore: number | null
      average: number | null
      rank: number | null
      comment: string | null
    } = latest
      ? {
          version: latest.version,
          lines: oldLines,
          totalScore: latest.totalScore,
          average: latest.average,
          rank: latest.rank,
          comment: latest.comment,
        }
      : {
          version: null,
          lines: await buildSubjectLines(db, card.studentId, card.termId),
          totalScore: card.totalScore,
          average: card.average,
          rank: card.rank,
          comment: card.comment,
        }

    const newLines = await buildSubjectLines(db, card.studentId, card.termId)
    const totals = await currentTotals(db, card.studentId, card.termId)
    const rank = await currentRank(db, card.studentId, card.termId, card.student.currentClassRoomId)

    return ok({
      old,
      new: {
        // A legacy card with no version first records version 1 (its present
        // state), so the correction itself becomes version 2.
        version: latest ? latest.version + 1 : 2,
        lines: newLines,
        totalScore: totals.totalScore,
        average: totals.average,
        rank: rank ?? card.rank,
        // The old comment is kept unless staff change it in the dialog.
        comment: card.comment,
      },
    })
  })
}
