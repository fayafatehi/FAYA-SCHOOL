// FUT-06 batch 2: shared server-side early-warning computation.
// Extracted from the API route so both the route and the server-rendered
// admin dashboard panel use one code path. Takes scoped student rows, gathers
// metrics in three queries per batch, scores with the pure assessStudent().
// Levels, scores and signals are for staff only: never send them to a family.
import { db } from "@/lib/prisma"
import { attendancePercentage } from "@/lib/promotion"
import { assessStudent, type RiskLevel, type RiskSignal, type StudentMetrics } from "@/lib/early-warning"
import { getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"

export interface EarlyWarningStudentRef {
  id: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  currentClass: { id: string; name: string; nameAr: string | null } | null
}

export interface EarlyWarningRow {
  studentId: string
  studentNo: string
  fullName: string
  fullNameAr: string | null
  classRoom: { id: string; name: string; nameAr: string | null } | null
  level: RiskLevel
  score: number
  signals: RiskSignal[]
  metrics: {
    attendanceRate: number | null
    overdueCount: number
    overallGradeAvg: number | null
    recentGradeAvg: number | null
  }
}

export interface EarlyWarningSummary {
  total: number
  high: number
  medium: number
  low: number
}

/** Past-due assignment window: ignore anything older than 90 days. */
export const OVERDUE_WINDOW_DAYS = 90

/** How many students are scored per round of queries. */
export const BATCH_SIZE = 200

/** The admin-dashboard scope: every ACTIVE student, in a stable order. */
export async function loadAdminScopeStudents(): Promise<EarlyWarningStudentRef[]> {
  return db.student.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    orderBy: { studentNo: "asc" },
  })
}

/**
 * S6.5: the scope for any staff viewer — ONE function for the API route and
 * the admin dashboard, so they cannot drift apart. A TEACHER (even one who is
 * also a parent) sees the students of their own classes only, exactly like
 * GET analytics/early-warning did; the admin family sees the whole school.
 */
export async function loadEarlyWarningStudents(session: { sub: string; roles: string[] }): Promise<EarlyWarningStudentRef[]> {
  if (session.roles.includes("TEACHER")) {
    const employee = await getTeacherEmployee(session.sub)
    const classIds = employee ? await getTeacherClassRoomIds(employee.id) : []
    if (classIds.length === 0) return []
    return db.student.findMany({
      where: { status: "ACTIVE", enrollments: { some: { classRoomId: { in: classIds }, status: "ACTIVE" } } },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
      orderBy: { studentNo: "asc" },
    })
  }
  return loadAdminScopeStudents()
}

function percent(score: number, maxScore: number): number | null {
  if (maxScore <= 0) return null
  return Math.round((score / maxScore) * 1000) / 10
}

/**
 * Score the given students and return rows sorted strongest-signal first plus
 * a level summary. Students may come from any scope (admin family, teacher
 * classes, parent children, student self) — scoping is the caller's job.
 */
export async function computeEarlyWarningRows(
  students: EarlyWarningStudentRef[]
): Promise<{ rows: EarlyWarningRow[]; summary: EarlyWarningSummary }> {
  const now = new Date()
  const rows: EarlyWarningRow[] = []
  for (let i = 0; i < students.length; i += BATCH_SIZE) {
    rows.push(...(await scoreBatch(students.slice(i, i + BATCH_SIZE), now)))
  }

  rows.sort((x, y) => y.score - x.score || x.studentNo.localeCompare(y.studentNo))
  const summary: EarlyWarningSummary = {
    total: rows.length,
    high: rows.filter((r) => r.level === "HIGH").length,
    medium: rows.filter((r) => r.level === "MEDIUM").length,
    low: rows.filter((r) => r.level === "LOW").length,
  }
  return { rows, summary }
}

/** Gathers the metrics of up to BATCH_SIZE students in three queries and scores them. */
async function scoreBatch(students: EarlyWarningStudentRef[], now: Date): Promise<EarlyWarningRow[]> {
  const since30 = new Date(now)
  since30.setDate(since30.getDate() - 30)
  const since90 = new Date(now)
  since90.setDate(since90.getDate() - OVERDUE_WINDOW_DAYS)

  const ids = students.map((s) => s.id)
  const classIds = Array.from(new Set(students.map((s) => s.currentClass?.id).filter((v): v is string => Boolean(v))))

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
          // Nobody can hand in a draft, so it never counts as missing.
          where: { classRoomId: { in: classIds }, status: { not: "DRAFT" }, dueDate: { lt: now, gte: since90 } },
          select: { id: true, classRoomId: true, submissions: { where: { studentId: { in: ids } }, select: { studentId: true } } },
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

  // Past-due per class: per assignment, the set of student ids that submitted.
  const overdueByClass = new Map<string, Array<Set<string>>>()
  for (const a of assignments) {
    const list = overdueByClass.get(a.classRoomId) ?? []
    list.push(new Set(a.submissions.map((s) => s.studentId)))
    overdueByClass.set(a.classRoomId, list)
  }

  return students.map((s) => {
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
}
