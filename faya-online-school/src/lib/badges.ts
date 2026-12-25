// FUT-09 — achievement badges. Schools define badges once (bilingual, icon,
// colour); a badge with a `rule` is awarded automatically when a student's
// numbers reach its `threshold`, and a badge without a rule is awarded by
// hand by staff. Everything here is deterministic and idempotent: syncing
// twice can never award the same badge twice, because StudentBadge is unique
// per (student, badge) and the sync uses createMany skipDuplicates.
//
// Rules (thresholds come from the badge definition, so schools tune them):
//  - ATTENDANCE_PCT    attendance percentage in the active academic year,
//    with the same conventions as the analytics: only SUBMITTED sessions,
//    attended = PRESENT + LATE, EXCUSED subtracts from the effective total.
//    A student with no effective records never qualifies (no fake 0%/100%).
//  - GRADE_AVG         sum(score)/sum(maxScore) over the year's GradeRecords,
//    as a percentage.
//  - HOMEWORK_ON_TIME  submissions handed in on or before the due date
//    (status SUBMITTED or GRADED).
//  - LIBRARY_LOANS     book loans of the school's library.

import { db } from "@/lib/prisma"

export const BADGE_RULES = ["ATTENDANCE_PCT", "GRADE_AVG", "HOMEWORK_ON_TIME", "LIBRARY_LOANS"] as const
export type BadgeRule = (typeof BADGE_RULES)[number]

// C4: one day of attendance must not be enough for a 95% badge, and one mark
// must not decide a grade average. Attendance needs at least 20 counted
// records (any status, SUBMITTED sessions) and grades at least 3 marks before
// a percentage exists at all — below that the stat is null and the badge
// never qualifies.
export const MIN_ATTENDANCE_DAYS = 20
export const MIN_GRADE_MARKS = 3

/** The numbers a rule looks at. Null = not enough data to judge. */
export interface StudentStats {
  attendancePct: number | null
  gradeAvg: number | null
  homeworkOnTime: number | null
  libraryLoans: number | null
}

export function isBadgeRule(value: unknown): value is BadgeRule {
  return typeof value === "string" && (BADGE_RULES as readonly string[]).includes(value)
}

/** True when the student's number reaches the threshold (inclusive). */
export function qualifiesForBadge(rule: BadgeRule, threshold: number, stats: StudentStats): boolean {
  const value = stats[rule === "ATTENDANCE_PCT" ? "attendancePct" : rule === "GRADE_AVG" ? "gradeAvg" : rule === "HOMEWORK_ON_TIME" ? "homeworkOnTime" : "libraryLoans"]
  if (value === null || value === undefined) return false
  return value >= threshold
}

/**
 * Pure decision core: which of the given active rule-badges does the student
 * qualify for? Definitions whose rule is unknown or whose threshold is junk
 * (not a positive number) never qualify — a misconfigured badge can not
 * award itself to everyone.
 */
export function evaluateBadgeRules(
  definitions: { id: string; code: string; rule: string | null; threshold: number | null }[],
  stats: StudentStats,
): string[] {
  const qualified: string[] = []
  for (const def of definitions) {
    if (!def.rule || !isBadgeRule(def.rule)) continue
    const threshold = def.threshold
    if (threshold === null || threshold === undefined || !Number.isFinite(threshold) || threshold <= 0) continue
    if (qualifiesForBadge(def.rule, threshold, stats)) qualified.push(def.id)
  }
  return qualified
}

/** The active academic year of a school, if it has one. */
async function activeYearId(schoolId: string): Promise<string | null> {
  const year = await db.academicYear.findFirst({ where: { schoolId, isActive: true }, select: { id: true } })
  return year?.id ?? null
}

/**
 * One student's numbers, used by the manual-award preview and the tests.
 * All four queries run in parallel; missing data comes back as null.
 */
export async function collectStudentStats(studentId: string, schoolId: string): Promise<StudentStats> {
  const yearId = await activeYearId(schoolId)
  const sessionFilter = yearId ? { classRoom: { academicYearId: yearId } } : undefined

  const [records, grades, homework, loans] = await Promise.all([
    db.attendanceRecord.groupBy({
      by: ["status"],
      where: { studentId, session: { status: "SUBMITTED", ...(sessionFilter ? { classRoom: sessionFilter.classRoom } : {}) } },
      _count: { _all: true },
    }),
    db.gradeRecord.aggregate({
      where: { studentId, ...(yearId ? { term: { academicYearId: yearId } } : {}) },
      _sum: { score: true, maxScore: true },
      _count: { _all: true },
    }),
    db.submission.findMany({
      where: {
        studentId,
        status: { in: ["SUBMITTED", "GRADED"] },
        submittedAt: { not: null },
        assignment: { schoolId, dueDate: { not: null } },
      },
      select: { submittedAt: true, assignment: { select: { dueDate: true } } },
    }).then((rows) => rows.filter((r) => r.submittedAt && r.assignment.dueDate && r.submittedAt <= r.assignment.dueDate).length),
    db.bookLoan.count({ where: { studentId, book: { schoolId } } }),
  ])

  const countOf = (status: string) => records.find((r) => r.status === status)?._count._all ?? 0
  const present = countOf("PRESENT")
  const late = countOf("LATE")
  const excused = countOf("EXCUSED")
  const total = present + late + countOf("ABSENT") + excused
  const effective = total - excused
  const attendancePct = total >= MIN_ATTENDANCE_DAYS && effective > 0 ? Math.round(((present + late) / effective) * 1000) / 10 : null

  const sumScore = grades._sum.score ?? 0
  const sumMax = grades._sum.maxScore ?? 0
  const gradeAvg = (grades._count._all ?? 0) >= MIN_GRADE_MARKS && sumMax > 0 ? Math.round((sumScore / sumMax) * 1000) / 10 : null

  return { attendancePct, gradeAvg, homeworkOnTime: homework, libraryLoans: loans }
}

export interface BadgeSyncResult {
  evaluated: number
  created: number
}

/**
 * Auto-award every active rule-badge of the school to every active student
 * who qualifies. Idempotent: StudentBadge is unique per (student, badge) and
 * createMany skips duplicates, so running it again creates nothing. All
 * qualification decisions happen on aggregates collected with grouped
 * queries — one pass over the school, not one query per student.
 */
export async function syncSchoolBadges(schoolId: string): Promise<BadgeSyncResult> {
  const [definitions, students, yearId] = await Promise.all([
    db.badgeDefinition.findMany({
      where: { schoolId, isActive: true, rule: { not: null } },
      select: { id: true, code: true, rule: true, threshold: true },
    }),
    db.student.findMany({ where: { schoolId, status: "ACTIVE" }, select: { id: true } }),
    activeYearId(schoolId),
  ])

  const studentIds = students.map((s) => s.id)
  if (definitions.length === 0 || studentIds.length === 0) return { evaluated: studentIds.length, created: 0 }
  const usable = definitions.filter((d) => {
    if (!d.rule || !isBadgeRule(d.rule)) return false
    return d.threshold !== null && Number.isFinite(d.threshold) && d.threshold > 0
  })
  if (usable.length === 0) return { evaluated: studentIds.length, created: 0 }

  // D3 — the school IS the scope: every query filters by the school (through
  // the active year, the class room, the term, the assignment or the book)
  // instead of carrying a list of 3,000 student ids, which on SQLite fails
  // with "Query parameter limit exceeded" once a school grows.
  const sessionWhere = yearId
    ? { status: "SUBMITTED" as const, classRoom: { academicYearId: yearId } }
    : { status: "SUBMITTED" as const, classRoom: { schoolId } }
  const termWhere = yearId ? { academicYearId: yearId } : { academicYear: { schoolId } }

  const [records, grades, homework, loans] = await Promise.all([
    db.attendanceRecord.groupBy({ by: ["studentId", "status"], where: { session: sessionWhere }, _count: { _all: true } }),
    db.gradeRecord.groupBy({ by: ["studentId"], where: { term: termWhere }, _sum: { score: true, maxScore: true }, _count: { _all: true } }),
    db.submission.findMany({
      where: { status: { in: ["SUBMITTED", "GRADED"] }, submittedAt: { not: null }, assignment: { schoolId, dueDate: { not: null } } },
      select: { studentId: true, submittedAt: true, assignment: { select: { dueDate: true } } },
    }),
    db.bookLoan.groupBy({ by: ["studentId"], where: { book: { schoolId } }, _count: { _all: true } }),
  ])

  // Shape the aggregates into per-student stats.
  const statsById = new Map<string, StudentStats>()
  const base = (id: string): StudentStats => {
    let s = statsById.get(id)
    if (!s) {
      s = { attendancePct: null, gradeAvg: null, homeworkOnTime: 0, libraryLoans: 0 }
      statsById.set(id, s)
    }
    return s
  }

  const byStatus = new Map<string, Map<string, number>>() // studentId → status → count
  for (const r of records) {
    const m = byStatus.get(r.studentId) ?? new Map<string, number>()
    m.set(r.status, r._count._all)
    byStatus.set(r.studentId, m)
  }
  for (const [id, m] of byStatus) {
    const present = m.get("PRESENT") ?? 0
    const late = m.get("LATE") ?? 0
    const excused = m.get("EXCUSED") ?? 0
    const total = present + late + (m.get("ABSENT") ?? 0) + excused
    const effective = total - excused
    base(id).attendancePct = total >= MIN_ATTENDANCE_DAYS && effective > 0 ? Math.round(((present + late) / effective) * 1000) / 10 : null
  }

  const gradeSum = new Map<string, { score: number; max: number; marks: number }>()
  for (const g of grades) gradeSum.set(g.studentId, { score: g._sum.score ?? 0, max: g._sum.maxScore ?? 0, marks: g._count._all })
  for (const [id, { score, max, marks }] of gradeSum) base(id).gradeAvg = marks >= MIN_GRADE_MARKS && max > 0 ? Math.round((score / max) * 1000) / 10 : null

  const onTime = new Map<string, number>()
  for (const h of homework) {
    if (h.submittedAt && h.assignment.dueDate && h.submittedAt <= h.assignment.dueDate) {
      onTime.set(h.studentId, (onTime.get(h.studentId) ?? 0) + 1)
    }
  }
  for (const [id, n] of onTime) base(id).homeworkOnTime = n

  for (const l of loans) {
    if (l.studentId) base(l.studentId).libraryLoans = l._count._all
  }

  const rows: { studentId: string; badgeId: string }[] = []
  for (const def of usable) {
    const rule = def.rule as BadgeRule
    const threshold = def.threshold as number
    for (const id of studentIds) {
      if (qualifiesForBadge(rule, threshold, base(id))) rows.push({ studentId: id, badgeId: def.id })
    }
  }

  // StudentBadge is unique per (student, badge). Skip everyone who already
  // holds the badge (SQLite createMany has no skipDuplicates), so a re-sync
  // can never double-award; a concurrent sync racing the same row would hit
  // the unique index and the P2002 mapping turns it into a clean 409.
  // A taken-back badge keeps its row (revokedAt set), so it is in `held` too:
  // the sync NEVER gives it again automatically; only a hand award revives it.
  // The badge ids already scope to THIS school (they came from its own
  // definitions), so no student-id list is needed here either.
  const held = new Set(
    (
      await db.studentBadge.findMany({
        where: { badgeId: { in: usable.map((d) => d.id) } },
        select: { studentId: true, badgeId: true },
      })
    ).map((h) => `${h.studentId}:${h.badgeId}`),
  )
  const fresh = rows.filter((r) => !held.has(`${r.studentId}:${r.badgeId}`))
  const res = fresh.length > 0 ? await db.studentBadge.createMany({ data: fresh }) : { count: 0 }
  return { evaluated: studentIds.length, created: res.count }
}
