// FUT-06 batch 1: role-scoped early-warning analytics.
//
// GET /api/v1/analytics/early-warning
//   STUDENT      → their own risk row
//   PARENT       → their linked children
//   TEACHER      → students in their classes (homeroom or subject)
//   ADMIN family → all ACTIVE students (capped, best-signal first)
//
// Permission: grades:read (held by TEACHER, PARENT, STUDENT, and the admin
// family). Scoping reuses the portal helpers so a parent can never see
// another family's data and a teacher only sees their own classes. The
// scoring itself is the pure, unit-tested assessStudent().
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { attendancePercentage } from "@/lib/promotion"
import { assessStudent, type StudentMetrics } from "@/lib/early-warning"
import { getTeacherEmployee, getTeacherClassRoomIds, getParentChildren } from "@/lib/portal"

/** Admin-family scope cap: dashboards show the strongest signals first. */
const ADMIN_LIMIT = 200
/** Past-due assignment window: ignore anything older than 90 days. */
const OVERDUE_WINDOW_DAYS = 90

interface StudentRow {
  id: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  currentClass: { id: string; name: string; nameAr: string | null } | null
}

function percent(score: number, maxScore: number): number | null {
  if (maxScore <= 0) return null
  return Math.round((score / maxScore) * 1000) / 10
}

/** GET /api/v1/analytics/early-warning */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const userId = g.session.sub
    const now = new Date()
    const since30 = new Date(now)
    since30.setDate(since30.getDate() - 30)
    const since90 = new Date(now)
    since90.setDate(since90.getDate() - OVERDUE_WINDOW_DAYS)

    // ---------------------------------------------------------- scoping
    let students: StudentRow[]
    if (roles.includes("TEACHER")) {
      const employee = await getTeacherEmployee(userId)
      const classIds = employee ? await getTeacherClassRoomIds(employee.id) : []
      students = classIds.length
        ? await db.student.findMany({
            where: { status: "ACTIVE", enrollments: { some: { classRoomId: { in: classIds }, status: "ACTIVE" } } },
            select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
            orderBy: { studentNo: "asc" },
          })
        : []
    } else if (roles.includes("PARENT") && !roles.includes("STUDENT")) {
      const children = await getParentChildren(userId)
      const ids = children.map((c) => c.studentId)
      students = ids.length
        ? await db.student.findMany({
            where: { id: { in: ids } },
            select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
            orderBy: { studentNo: "asc" },
          })
        : []
    } else if (roles.includes("STUDENT")) {
      const self = await db.student.findUnique({
        where: { userId },
        select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
      })
      students = self ? [self] : []
    } else {
      students = await db.student.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
        orderBy: { studentNo: "asc" },
        take: ADMIN_LIMIT,
      })
    }

    if (students.length === 0) {
      return ok({ role: roles[0] ?? "USER", generatedAt: now.toISOString(), summary: { total: 0, high: 0, medium: 0, low: 0 }, students: [] })
    }

    const ids = students.map((s) => s.id)
    const classIds = Array.from(new Set(students.map((s) => s.currentClass?.id).filter((v): v is string => Boolean(v))))

    // ------------------------------------------------- batched metrics
    const [attendanceRows, gradeRows, assignments] = await Promise.all([
      db.attendanceRecord.findMany({
        where: { studentId: { in: ids }, session: { date: { gte: since30 } } },
        select: { studentId: true, status: true },
      }),
      db.gradeRecord.findMany({
        where: { studentId: { in: ids } },
        select: { studentId: true, score: true, maxScore: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      classIds.length
        ? db.assignment.findMany({
            where: { classRoomId: { in: classIds }, dueDate: { lt: now, gte: since90 } },
            select: { id: true, classRoomId: true, submissions: { select: { studentId: true } } },
          })
        : Promise.resolve([]),
    ])

    const attendance = new Map<string, { present: number; excused: number; total: number }>()
    for (const r of attendanceRows) {
      const a = attendance.get(r.studentId) ?? { present: 0, excused: 0, total: 0 }
      a.total += 1
      if (r.status === "PRESENT" || r.status === "LATE") a.present += 1
      if (r.status === "EXCUSED") a.excused += 1
      attendance.set(r.studentId, a)
    }

    const grades = new Map<string, number[]>()
    for (const r of gradeRows) {
      const p = percent(r.score, r.maxScore)
      if (p === null) continue
      const list = grades.get(r.studentId) ?? []
      list.push(p)
      grades.set(r.studentId, list)
    }

    // Past-due per class: total count and, per assignment, who submitted.
    const overdueByClass = new Map<string, Array<Set<string>>>()
    for (const a of assignments) {
      const list = overdueByClass.get(a.classRoomId) ?? []
      list.push(new Set(a.submissions.map((s) => s.studentId)))
      overdueByClass.set(a.classRoomId, list)
    }

    // ------------------------------------------------------- assess
    const rows = students.map((s) => {
      const a = attendance.get(s.id)
      const gList = grades.get(s.id) ?? []
      const overall = gList.length ? Math.round((gList.reduce((x, y) => x + y, 0) / gList.length) * 10) / 10 : null
      const recentList = gList.slice(-5)
      const recent = recentList.length >= 2 ? Math.round((recentList.reduce((x, y) => x + y, 0) / recentList.length) * 10) / 10 : null

      const overdue = s.currentClass ? overdueByClass.get(s.currentClass.id) : undefined
      const overdueCount = overdue ? overdue.filter((submitters) => !submitters.has(s.id)).length : 0
      const missingRatio = overdue && overdue.length > 0 ? overdueCount / overdue.length : null

      const metrics: StudentMetrics = {
        attendanceRate: a && a.total > 0 ? attendancePercentage(a.present, a.total, a.excused) : null,
        overdueCount,
        missingRatio: overdueCount > 0 ? missingRatio : null,
        overallGradeAvg: overall,
        recentGradeAvg: recent,
      }
      const assessment = assessStudent(metrics)
      return {
        studentId: s.id,
        studentNo: s.studentNo,
        fullName: s.fullName,
        fullNameAr: s.fullNameAr,
        classRoom: s.currentClass ? { id: s.currentClass.id, name: s.currentClass.name, nameAr: s.currentClass.nameAr } : null,
        level: assessment.level,
        score: assessment.score,
        signals: assessment.signals,
        metrics: {
          attendanceRate: metrics.attendanceRate,
          overdueCount: metrics.overdueCount,
          overallGradeAvg: metrics.overallGradeAvg,
          recentGradeAvg: metrics.recentGradeAvg,
        },
      }
    })

    rows.sort((x, y) => y.score - x.score || x.studentNo.localeCompare(y.studentNo))
    const summary = {
      total: rows.length,
      high: rows.filter((r) => r.level === "HIGH").length,
      medium: rows.filter((r) => r.level === "MEDIUM").length,
      low: rows.filter((r) => r.level === "LOW").length,
    }

    return ok({ role: roles[0] ?? "USER", generatedAt: now.toISOString(), summary, students: rows })
  })
}
