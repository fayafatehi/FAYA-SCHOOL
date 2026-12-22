// Performance analytics (Phase 6, P6-14/P6-16): per class-subject weighted
// averages, letter-grade distribution and exam averages for a term/class.
// Students and parents are not served here; teachers are scoped to their
// classes, admin-family roles unrestricted.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { hasPortalAdminRole } from "@/lib/portal"
import { weightedAverage, letterFromPct, gpaFromPct, round1, type WeightedRecord } from "@/lib/grading"

/** GET /api/v1/grades/analytics?termId&classRoomId — class performance overview. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response
    const session = g.session

    const url = new URL(req.url)
    const termId = url.searchParams.get("termId") ?? ""
    const classRoomId = url.searchParams.get("classRoomId") ?? ""
    if (!termId || !classRoomId) return fail("VALIDATION_ERROR", "termId and classRoomId are required", 422)

    const isAdmin = hasPortalAdminRole(session.roles)
    if (!isAdmin && !session.roles.includes("TEACHER")) {
      return fail("FORBIDDEN", "Analytics are available to staff only", 403)
    }
    if (!isAdmin) {
      const employee = await getTeacherEmployee(session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      if (!classIds.includes(classRoomId)) return fail("FORBIDDEN", "Class is not one of yours", 403)
    }

    const classSubjectRows = await db.classSubject.findMany({
      where: { classRoomId },
      include: { subject: { select: { id: true, name: true, nameAr: true } } },
      orderBy: { id: "asc" },
    })

    const enrollments = await db.enrollment.findMany({
      where: { classRoomId, status: "ACTIVE" },
      select: { studentId: true },
    })
    const studentIds = enrollments.map((e) => e.studentId)

    const records = studentIds.length
      ? await db.gradeRecord.findMany({
          where: { studentId: { in: studentIds }, termId, classSubjectId: { in: classSubjectRows.map((c) => c.id) } },
          select: { studentId: true, classSubjectId: true, type: true, score: true, maxScore: true },
        })
      : []

    const exams = await db.exam.findMany({
      where: { classRoomId, termId },
      select: { id: true, title: true, titleAr: true, totalScore: true, results: { where: { status: "GRADED", score: { not: null } }, select: { score: true } } },
    })

    // Per class-subject: class average (weighted where weights configured),
    // grade distribution across students, and per-student averages.
    const byClassSubject = new Map<string, Map<string, WeightedRecord[]>>() // csId -> studentId -> records
    for (const r of records) {
      let perStudent = byClassSubject.get(r.classSubjectId)
      if (!perStudent) {
        perStudent = new Map()
        byClassSubject.set(r.classSubjectId, perStudent)
      }
      const list = perStudent.get(r.studentId) ?? []
      list.push({ type: r.type, score: r.score, maxScore: r.maxScore })
      perStudent.set(r.studentId, list)
    }

    const subjects = classSubjectRows.map((cs) => {
      const weights = cs.weights ? (JSON.parse(cs.weights) as Record<string, number>) : null
      const perStudent = byClassSubject.get(cs.id) ?? new Map()
      const studentAverages = [...perStudent.entries()].map(([studentId, recs]) => {
        const pct = round1(weightedAverage(recs, weights))
        return { studentId, average: pct, letter: letterFromPct(pct), gpa: gpaFromPct(pct) }
      })
      const classAvg = studentAverages.length
        ? round1(studentAverages.reduce((s, a) => s + a.average, 0) / studentAverages.length)
        : null
      const distribution: Record<string, number> = {}
      for (const a of studentAverages) distribution[a.letter] = (distribution[a.letter] ?? 0) + 1
      return {
        classSubjectId: cs.id,
        subject: { id: cs.subject.id, name: cs.subject.name, nameAr: cs.subject.nameAr },
        weighted: !!weights,
        studentCount: studentAverages.length,
        classAverage: classAvg,
        classGpa: classAvg !== null ? gpaFromPct(classAvg) : null,
        distribution,
      }
    })

    const examSummaries = exams.map((e) => {
      const scores = e.results.map((r) => r.score ?? 0)
      const avg = scores.length ? round1(scores.reduce((s, v) => s + v, 0) / scores.length) : null
      return {
        id: e.id,
        title: e.title,
        titleAr: e.titleAr,
        totalScore: e.totalScore,
        gradedCount: scores.length,
        average: avg,
        averagePct: avg !== null && e.totalScore > 0 ? round1((avg / e.totalScore) * 100) : null,
      }
    })

    // Class-level overall average across subjects (mean of subject averages).
    const subjectAvgs = subjects.filter((s) => s.classAverage !== null).map((s) => s.classAverage as number)
    const overall = subjectAvgs.length ? round1(subjectAvgs.reduce((a, b) => a + b, 0) / subjectAvgs.length) : null

    return ok({
      termId,
      classRoomId,
      overall: { average: overall, gpa: overall !== null ? gpaFromPct(overall) : null },
      subjects,
      exams: examSummaries,
    })
  })
}
