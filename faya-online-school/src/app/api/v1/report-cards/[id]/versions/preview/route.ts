// R2: what staff see before confirming a correction — the values the
// published card shows now (its newest version) beside what the new version
// would record, recalculated from the current gradebook. The card itself is
// not changed; one that was never frozen is frozen first, as on any read.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { buildSubjectLines, currentStanding, ensurePublishedSnapshot, newestVersion, parseVersionLines } from "@/lib/report-cards"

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

    await ensurePublishedSnapshot(card)
    const latest = await newestVersion(db, id)
    if (!latest) return fail("NOT_FOUND", "Report card not found", 404)
    const standing = await currentStanding(db, { ...card, rank: latest.rank ?? card.rank }, card.student.currentClassRoomId)

    return ok({
      old: {
        version: latest.version,
        lines: parseVersionLines(latest.lines) ?? [],
        totalScore: latest.totalScore,
        average: latest.average,
        rank: latest.rank,
        comment: latest.comment,
      },
      new: {
        version: latest.version + 1,
        lines: await buildSubjectLines(db, card.studentId, card.termId),
        ...standing,
        // The old comment is kept unless staff change it in the dialog.
        comment: latest.comment,
      },
    })
  })
}
