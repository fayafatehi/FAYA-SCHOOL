// Report cards for a student (published-only for students & parents) with
// per-subject aggregation lines built from the term's GradeRecords.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { letterFromPct, gpaFromPct, weightedAverage } from "@/lib/grading"
import {
  hasPortalAdminRole,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
  isChildOfParent,
} from "@/lib/portal"

/** GET /api/v1/report-cards?studentId=&termId= */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const studentIdParam = url.searchParams.get("studentId") || ""
    const termId = url.searchParams.get("termId") || ""

    const roles = g.session.roles
    const isAdmin = hasPortalAdminRole(roles)
    const isTeacher = roles.includes("TEACHER")

    let studentId = studentIdParam
    if (roles.includes("STUDENT")) {
      const scope = await getStudentScope(g.session.sub)
      if (!scope) return fail("FORBIDDEN", "No student profile linked", 403)
      if (studentId && studentId !== scope.studentId) {
        return fail("FORBIDDEN", "Students can only view their own report cards", 403)
      }
      studentId = scope.studentId
    } else if (isTeacher) {
      // Teachers are scoped to the classes they teach: the requested student
      // must be actively enrolled in one of them (no cross-class reads).
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      if (!studentId) return fail("VALIDATION_ERROR", "studentId is required", 422)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const enrolled = classIds.length
        ? await db.enrollment.findFirst({
            where: { studentId, status: "ACTIVE", classRoomId: { in: classIds } },
            select: { id: true },
          })
        : null
      if (!enrolled) return fail("FORBIDDEN", "Student is not in one of your classes", 403)
    } else if (!isAdmin) {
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
        // Students & parents only see published cards (teachers are scoped
        // above; admins unrestricted).
        ...(isTeacher || isAdmin ? {} : { publishedAt: { not: null } }),
      },
      orderBy: { term: { startDate: "desc" } },
      include: { term: { select: { id: true, name: true } } },
    })

    // Subject-level aggregation of the student's GradeRecords per term.
    const termIds = [...new Set(cards.map((c) => c.termId))]
    const records = termIds.length
      ? await db.gradeRecord.findMany({
          where: { studentId, termId: { in: termIds } },
          include: {
            classSubject: {
              select: { id: true, weights: true, subject: { select: { name: true, nameAr: true } } },
            },
          },
        })
      : []

    // Version history is staff-only (fix task 5): one query for all cards.
    const cardIds = cards.map((c) => c.id)
    const allVersions =
      isTeacher || isAdmin
        ? await db.reportCardVersion.findMany({
            where: { cardId: { in: cardIds } },
            orderBy: { version: "desc" },
          })
        : []
    const versionsByCard = new Map<string, typeof allVersions>()
    for (const v of allVersions) {
      const list = versionsByCard.get(v.cardId) ?? []
      list.push(v)
      versionsByCard.set(v.cardId, list)
    }

    return ok({
      items: cards.map((card) => {
        const bySubject = new Map<
          string,
          {
            name: string
            nameAr: string | null
            weights: Record<string, number> | null
            records: { type: string; score: number; maxScore: number }[]
          }
        >()
        for (const r of records) {
          if (r.termId !== card.termId) continue
          const agg = bySubject.get(r.classSubjectId) ?? {
            name: r.classSubject.subject.name,
            nameAr: r.classSubject.subject.nameAr,
            weights: r.classSubject.weights ? (JSON.parse(r.classSubject.weights) as Record<string, number>) : null,
            records: [],
          }
          agg.records.push({ type: r.type, score: r.score, maxScore: r.maxScore })
          bySubject.set(r.classSubjectId, agg)
        }
        const lines = [...bySubject.entries()].map(([classSubjectId, agg]) => {
          const average = Math.round(weightedAverage(agg.records, agg.weights) * 10) / 10
          return {
            classSubjectId,
            subject: { name: agg.name, nameAr: agg.nameAr },
            recordCount: agg.records.length,
            weighted: !!agg.weights,
            average,
            letter: letterFromPct(average),
          }
        })
        return {
          id: card.id,
          term: { id: card.term.id, name: card.term.name },
          totalScore: card.totalScore,
          average: card.average,
          rank: card.rank,
          gpa: gpaFromPct(card.average),
          letter: letterFromPct(card.average),
          comment: card.comment,
          publishedAt: card.publishedAt,
          lines,
          // Version history is staff-only (fix task 5).
          versions: (versionsByCard.get(card.id) ?? []).slice(0, 20).map((v) => ({
            version: v.version,
            reason: v.reason,
            comment: v.comment,
            average: v.average,
            publishedAt: v.publishedAt,
            createdAt: v.createdAt,
          })),
        }
      }),
    })
  })
}
