// Generate (or regenerate) report cards for every ACTIVE-enrolled student of a
// class, ranked by term average percentage. Cards stay unpublished.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { rankClass } from "@/lib/report-cards"

const generateSchema = z.object({
  termId: z.string().min(1),
  classRoomId: z.string().min(1),
})

/** POST /api/v1/report-cards/generate — guard grades:manage. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response

    const body = generateSchema.parse(await req.json())

    const term = await db.term.findUnique({ where: { id: body.termId }, select: { id: true } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)

    const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId }, select: { id: true } })
    if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)

    // grades:manage is also held by TEACHER: scope them to the classes they
    // teach (homeroom or classSubjects). Admin-family roles are unrestricted.
    if (!hasPortalAdminRole(g.session.roles)) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      if (!classIds.includes(body.classRoomId)) {
        return fail("FORBIDDEN", "You can only generate report cards for your own classes", 403)
      }
    }

    const ranked = await rankClass(db, body.termId, body.classRoomId)

    const generator = await db.employee.findUnique({
      where: { userId: g.session.sub },
      select: { id: true },
    })

    // Fix task 5: published cards are locked — regeneration must not
    // overwrite them; they are skipped and reported.
    const published = await db.reportCard.findMany({
      where: { termId: body.termId, studentId: { in: ranked.map((r) => r.studentId) }, publishedAt: { not: null } },
      select: { studentId: true },
    })
    const publishedIds = new Set(published.map((p) => p.studentId))

    let generated = 0
    let skippedPublished = 0
    for (const row of ranked) {
      if (publishedIds.has(row.studentId)) {
        skippedPublished++
        continue
      }

      await db.reportCard.upsert({
        where: { termId_studentId: { termId: body.termId, studentId: row.studentId } },
        create: {
          termId: body.termId,
          studentId: row.studentId,
          totalScore: row.totalScore,
          average: row.average,
          rank: row.rank,
          publishedAt: null,
          generatedById: generator?.id ?? null,
        },
        update: {
          totalScore: row.totalScore,
          average: row.average,
          rank: row.rank,
          generatedById: generator?.id ?? null,
        },
      })
      generated++
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "ReportCard",
      entityId: body.classRoomId,
      meta: { generated, skippedPublished, termId: body.termId, classRoomId: body.classRoomId },
      ip: getClientIp(req),
    })

    return ok({ generated, skippedPublished })
  })
}
