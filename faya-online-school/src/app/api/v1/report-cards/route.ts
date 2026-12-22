// Report cards for a student (published-only for students & parents) with
// per-subject aggregation lines built from the term's GradeRecords.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { getStudentScope, getParentChildren, isChildOfParent } from "@/lib/portal"

const ADMIN_ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER", "HR_MANAGER"]

/** GET /api/v1/report-cards?studentId=&termId= */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const studentIdParam = url.searchParams.get("studentId") || ""
    const termId = url.searchParams.get("termId") || ""

    const roles = g.session.roles
    const privileged = roles.includes("TEACHER") || ADMIN_ROLES.some((r) => roles.includes(r))

    let studentId = studentIdParam
    if (roles.includes("STUDENT")) {
      const scope = await getStudentScope(g.session.sub)
      if (!scope) return fail("FORBIDDEN", "No student profile linked", 403)
      if (studentId && studentId !== scope.studentId) {
        return fail("FORBIDDEN", "Students can only view their own report cards", 403)
      }
      studentId = scope.studentId
    } else if (!privileged) {
      const children = await getParentChildren(g.session.sub)
      if (!studentId) studentId = children[0]?.studentId ?? ""
      if (!studentId || !isChildOfParent(children, studentId)) {
        return fail("FORBIDDEN", "Student is not your child", 403)
      }
    }

    if (!studentId) return fail("VALIDATION_ERROR", "studentId is required", 422)

    const cards = await db.reportCard.findMany({
      where: {
        studentId,
        ...(termId ? { termId } : {}),
        // Students & parents only see published cards.
        ...(privileged ? {} : { publishedAt: { not: null } }),
      },
      orderBy: { term: { startDate: "desc" } },
      include: { term: { select: { id: true, name: true } } },
    })

    // Subject-level aggregation of the student's GradeRecords per term.
    const termIds = [...new Set(cards.map((c) => c.termId))]
    const records = termIds.length
      ? await db.gradeRecord.findMany({
          where: { studentId, termId: { in: termIds } },
          include: { classSubject: { include: { subject: { select: { name: true, nameAr: true } } } } },
        })
      : []

    return ok({
      items: cards.map((card) => {
        const bySubject = new Map<string, { name: string; nameAr: string | null; pcts: number[] }>()
        for (const r of records) {
          if (r.termId !== card.termId) continue
          const agg = bySubject.get(r.classSubjectId) ?? {
            name: r.classSubject.subject.name,
            nameAr: r.classSubject.subject.nameAr,
            pcts: [],
          }
          agg.pcts.push(r.maxScore === 0 ? 0 : (r.score / r.maxScore) * 100)
          bySubject.set(r.classSubjectId, agg)
        }
        const lines = [...bySubject.entries()].map(([classSubjectId, agg]) => ({
          classSubjectId,
          subject: { name: agg.name, nameAr: agg.nameAr },
          recordCount: agg.pcts.length,
          average: Math.round((agg.pcts.reduce((sum, p) => sum + p, 0) / agg.pcts.length) * 10) / 10,
        }))
        return {
          id: card.id,
          term: { id: card.term.id, name: card.term.name },
          totalScore: card.totalScore,
          average: card.average,
          rank: card.rank,
          comment: card.comment,
          publishedAt: card.publishedAt,
          lines,
        }
      }),
    })
  })
}
