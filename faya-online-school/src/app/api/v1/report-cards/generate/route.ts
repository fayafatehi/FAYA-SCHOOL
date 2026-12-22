// Generate (or regenerate) report cards for every ACTIVE-enrolled student of a
// class, ranked by term average percentage. Cards stay unpublished.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"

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

    const enrollments = await db.enrollment.findMany({
      where: { classRoomId: body.classRoomId, status: "ACTIVE" },
      select: { studentId: true },
    })
    const studentIds = enrollments.map((e) => e.studentId)

    // GradeRecords of those students for this term, scoped to this class.
    const records = studentIds.length
      ? await db.gradeRecord.findMany({
          where: { studentId: { in: studentIds }, termId: body.termId, classSubject: { classRoomId: body.classRoomId } },
          select: { studentId: true, score: true, maxScore: true },
        })
      : []

    // Aggregate per student; students with zero records are skipped.
    const byStudent = new Map<string, { totalScore: number; pcts: number[] }>()
    for (const r of records) {
      const agg = byStudent.get(r.studentId) ?? { totalScore: 0, pcts: [] }
      agg.totalScore += r.score
      agg.pcts.push(r.maxScore === 0 ? 0 : (r.score / r.maxScore) * 100)
      byStudent.set(r.studentId, agg)
    }

    const ranked = [...byStudent.entries()]
      .map(([studentId, agg]) => ({
        studentId,
        totalScore: agg.totalScore,
        averagePct: Math.round((agg.pcts.reduce((sum, p) => sum + p, 0) / agg.pcts.length) * 10) / 10,
      }))
      .sort((a, b) => b.averagePct - a.averagePct)

    const generator = await db.employee.findUnique({
      where: { userId: g.session.sub },
      select: { id: true },
    })

    // Ties share the rank of the first student with the same average.
    let generated = 0
    let lastAverage: number | null = null
    let lastRank = 0
    for (let i = 0; i < ranked.length; i++) {
      const row = ranked[i]
      const rank = lastAverage !== null && row.averagePct === lastAverage ? lastRank : i + 1
      lastAverage = row.averagePct
      lastRank = rank

      await db.reportCard.upsert({
        where: { termId_studentId: { termId: body.termId, studentId: row.studentId } },
        create: {
          termId: body.termId,
          studentId: row.studentId,
          totalScore: row.totalScore,
          average: row.averagePct,
          rank,
          publishedAt: null,
          generatedById: generator?.id ?? null,
        },
        update: {
          totalScore: row.totalScore,
          average: row.averagePct,
          rank,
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
      meta: { generated, termId: body.termId, classRoomId: body.classRoomId },
      ip: getClientIp(req),
    })

    return ok({ generated })
  })
}
