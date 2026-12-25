// FUT-08 part 2 — attendance analytics, counted in the DATABASE.
//
// Conventions (shared with src/lib/promotion.ts):
//  - Sessions counted: AttendanceSession rows with status "SUBMITTED" (the
//    teacher actually took the attendance) whose date falls inside the
//    period. Draft sessions are never counted.
//  - Records: one AttendanceRecord per student per counted session.
//  - attended = PRESENT + LATE; EXCUSED subtracts from the effective total:
//    pct = attended / (records - excused). A class or student with no
//    effective records shows "no data" (null), never 0% or 100%.
//
// Everything is aggregated with Prisma groupBy — NO raw SQL, so the same
// code runs on SQLite and PostgreSQL. Dates are handled in the SERVER's
// LOCAL time: attendance/sessions saves a session's date as local midnight
// (`new Date("YYYY-MM-DDT00:00:00")`), so the period limits are built with
// `new Date(year, month - 1, day)` and weekdays/months are read with
// getDay()/getMonth() — a Sunday 1 November session stays Sunday 1 November
// no matter which timezone the server runs in.

import { db } from "@/lib/prisma"

export interface AttendancePeriod {
  from: string // "YYYY-MM-DD" (inclusive, server-local day)
  to: string // "YYYY-MM-DD" (inclusive, server-local day)
}

export interface AttendanceCounts {
  records: number
  present: number
  late: number
  absent: number
  excused: number
}

export interface AttendanceClassRow {
  classRoomId: string
  className: string
  classNameAr: string
  counts: AttendanceCounts
  pct: number | null
}

export interface AttendanceWeekdayRow {
  dayOfWeek: number // 0 = Sunday (getDay())
  counts: AttendanceCounts
  pct: number | null
}

export interface AttendanceMonthRow {
  month: string // "YYYY-MM" (getMonth())
  counts: AttendanceCounts
  pct: number | null
}

export interface AttendanceStudentRow {
  studentId: string
  fullName: string
  fullNameAr: string | null
  studentNo: string
  classRoomId: string
  className: string
  classNameAr: string
  counts: AttendanceCounts
  pct: number | null
}

export interface AttendanceAnalyticsResult {
  period: AttendancePeriod
  previousPeriod: AttendancePeriod
  countedSessions: number
  /** SUBMITTED sessions inside the PREVIOUS period — when 0 there is nothing
   * to compare with, and the rising-absences watchlist is empty on purpose. */
  previousSessions: number
  current: { counts: AttendanceCounts; pct: number | null }
  previous: { counts: AttendanceCounts; pct: number | null }
  deltaPct: number | null
  classes: AttendanceClassRow[]
  weekdays: AttendanceWeekdayRow[]
  months: AttendanceMonthRow[]
  frequentLateness: { studentId: string; fullName: string; fullNameAr: string | null; className: string; classNameAr: string; late: number }[]
  risingAbsences: { studentId: string; fullName: string; fullNameAr: string | null; className: string; classNameAr: string; currentAbsences: number; previousAbsences: number; delta: number }[]
}

const MIN_LATE_FOR_FREQUENT = 3
const MIN_ABSENT_FOR_RISING = 2

/** Server-local midnight of a "YYYY-MM-DD" day. */
function localDay(day: string, offsetDays = 0): Date {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y, m - 1, d + offsetDays)
}

/** "YYYY-MM-DD" from a date, in the server's LOCAL time. */
function fmtLocal(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** The window of the same length immediately before the given period. Both
 * endpoints are inclusive: for 2026-12-01..2026-12-07 (7 days) it returns
 * 2026-11-24..2026-11-30 — never touching the current window. */
export function previousPeriod(period: AttendancePeriod): AttendancePeriod {
  const lenDays = Math.round((localDay(period.to, 1).getTime() - localDay(period.from).getTime()) / 86_400_000)
  const prevTo = localDay(period.from, -1) // the day right before the current window
  const prevFrom = localDay(period.from, -lenDays) // walk back the same length
  return { from: fmtLocal(prevFrom), to: fmtLocal(prevTo) }
}

function countsOf(rows: { status: string; n: number }[]): AttendanceCounts {
  const get = (s: string) => rows.filter((r) => r.status === s).reduce((sum, r) => sum + r.n, 0)
  const counts = {
    present: get("PRESENT"),
    late: get("LATE"),
    absent: get("ABSENT"),
    excused: get("EXCUSED"),
  }
  return { ...counts, records: counts.present + counts.late + counts.absent + counts.excused }
}

export function attendancePct(c: { present: number; late: number; excused: number; records: number }): number | null {
  const effective = c.records - c.excused
  if (effective <= 0) return null
  return Math.round(((c.present + c.late) / effective) * 1000) / 10
}

/** SUBMITTED sessions inside the period, optionally limited to classes. */
async function loadSessions(period: AttendancePeriod, classRoomIds: string[] | null) {
  return db.attendanceSession.findMany({
    where: {
      status: "SUBMITTED",
      date: { gte: localDay(period.from), lt: localDay(period.to, 1) },
      ...(classRoomIds && classRoomIds.length > 0 ? { classRoomId: { in: classRoomIds } } : {}),
    },
    select: { id: true, classRoomId: true, date: true },
  })
}

/** One grouped aggregate: sessionId × status. */
async function recordCountsBySession(sessionIds: string[]) {
  if (sessionIds.length === 0) return []
  return db.attendanceRecord.groupBy({
    by: ["sessionId", "status"],
    where: { sessionId: { in: sessionIds } },
    _count: { _all: true },
  })
}

/** The second grouped aggregate: studentId × status. */
async function recordCountsByStudent(sessionIds: string[]) {
  if (sessionIds.length === 0) return []
  return db.attendanceRecord.groupBy({
    by: ["studentId", "status"],
    where: { sessionId: { in: sessionIds } },
    _count: { _all: true },
  })
}

/**
 * The full analytics payload for one period. All counting happens in the
 * database (two groupBy queries over the period's sessions); the application
 * only shapes rows. Weekday and month come from the session date in the
 * server's LOCAL time — the same convention attendance/sessions saves with.
 */
export async function attendanceAnalytics(period: AttendancePeriod, classRoomIds: string[] | null): Promise<AttendanceAnalyticsResult> {
  const prev = previousPeriod(period)
  const scope = classRoomIds && classRoomIds.length > 0 ? classRoomIds : null

  const [sessions, prevSessions, classes] = await Promise.all([
    loadSessions(period, scope),
    loadSessions(prev, scope),
    // D4 — the table lists the ACTIVE year's classes; an older class appears
    // only when it actually held a SUBMITTED session inside the chosen days.
    db.classRoom.findMany({
      where: {
        ...(scope ? { id: { in: scope } } : {}),
        OR: [
          { academicYear: { isActive: true } },
          {
            attendanceSessions: {
              some: { status: "SUBMITTED", date: { gte: localDay(period.from), lt: localDay(period.to, 1) } },
            },
          },
        ],
      },
      select: { id: true, name: true, nameAr: true },
    }),
  ])

  const recordCounts = await recordCountsBySession(sessions.map((s) => s.id))
  const prevStudentCounts = await recordCountsByStudent(prevSessions.map((s) => s.id))
  const studentCounts = await recordCountsByStudent(sessions.map((s) => s.id))

  const n = (v: bigint | number) => Number(v)
  const sessionById = new Map(sessions.map((s) => [s.id, s]))

  // Overall + per class + per weekday + per month, shaped from the per-session
  // counts and the sessions' LOCAL date parts.
  const overallRows: { status: string; n: number }[] = []
  const byClass = new Map<string, { status: string; n: number }[]>()
  const byDow = new Map<number, { status: string; n: number }[]>()
  const byMonth = new Map<string, { status: string; n: number }[]>()
  for (const r of recordCounts) {
    const session = sessionById.get(r.sessionId)
    if (!session) continue
    const row = { status: r.status, n: n(r._count._all) }
    overallRows.push(row)
    const cls = byClass.get(session.classRoomId) ?? []
    cls.push(row)
    byClass.set(session.classRoomId, cls)
    const dow = session.date.getDay() // local weekday, 0 = Sunday
    const dowRows = byDow.get(dow) ?? []
    dowRows.push(row)
    byDow.set(dow, dowRows)
    const month = `${session.date.getFullYear()}-${String(session.date.getMonth() + 1).padStart(2, "0")}`
    const monthRows = byMonth.get(month) ?? []
    monthRows.push(row)
    byMonth.set(month, monthRows)
  }

  const currentCounts = countsOf(overallRows)
  const currentPct = attendancePct(currentCounts)

  // Per class — EVERY class in scope gets a row, even one with no records
  // ("no data", null), so the table never silently hides a class.
  const classRows: AttendanceClassRow[] = classes
    .map((c) => {
      const counts = countsOf(byClass.get(c.id) ?? [])
      return {
        classRoomId: c.id,
        className: c.name,
        classNameAr: c.nameAr,
        counts,
        pct: attendancePct(counts),
      }
    })
    .sort((a, b) => (a.className < b.className ? -1 : a.className > b.className ? 1 : 0))

  const weekdays: AttendanceWeekdayRow[] = [...byDow.entries()]
    .map(([dayOfWeek, rows]) => {
      const counts = countsOf(rows)
      return { dayOfWeek, counts, pct: attendancePct(counts) }
    })
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
  const months: AttendanceMonthRow[] = [...byMonth.entries()]
    .map(([month, rows]) => {
      const counts = countsOf(rows)
      return { month, counts, pct: attendancePct(counts) }
    })
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))

  const previousCounts = countsOf(
    (await recordCountsBySession(prevSessions.map((s) => s.id))).map((r) => ({ status: r.status, n: n(r._count._all) }))
  )
  const previousPct = attendancePct(previousCounts)

  // Per student: names + the student's current class, frequent lateness and
  // rising absences. With NO sessions in the previous period there is nothing
  // to compare with — the rising-absences list stays empty on purpose.
  const studentInfos = await db.student.findMany({
    where: { id: { in: studentCounts.map((r) => r.studentId) } },
    select: {
      id: true,
      fullName: true,
      fullNameAr: true,
      studentNo: true,
      currentClass: { select: { id: true, name: true, nameAr: true } },
    },
  })
  const infoById = new Map(studentInfos.map((s) => [s.id, s]))
  const classLabelOf = (studentId: string) => {
    const cls = infoById.get(studentId)?.currentClass
    return {
      classRoomId: cls?.id ?? "",
      className: cls?.name ?? "—",
      classNameAr: cls?.nameAr ?? "—",
    }
  }

  const currentByStudent = new Map<string, Map<string, number>>()
  for (const r of studentCounts) {
    const m = currentByStudent.get(r.studentId) ?? new Map<string, number>()
    m.set(r.status, (m.get(r.status) ?? 0) + n(r._count._all))
    currentByStudent.set(r.studentId, m)
  }
  const prevByStudent = new Map<string, Map<string, number>>()
  for (const r of prevStudentCounts) {
    const m = prevByStudent.get(r.studentId) ?? new Map<string, number>()
    m.set(r.status, (m.get(r.status) ?? 0) + n(r._count._all))
    prevByStudent.set(r.studentId, m)
  }

  const frequentLateness = [...currentByStudent.entries()]
    .map(([studentId, m]) => ({
      studentId,
      fullName: infoById.get(studentId)?.fullName ?? studentId,
      fullNameAr: infoById.get(studentId)?.fullNameAr ?? null,
      ...classLabelOf(studentId),
      late: m.get("LATE") ?? 0,
    }))
    .filter((row) => row.late >= MIN_LATE_FOR_FREQUENT)
    .sort((a, b) => b.late - a.late || a.fullName.localeCompare(b.fullName))
    .slice(0, 10)

  const previousSessionsCount = prevSessions.length
  const risingAbsences =
    previousSessionsCount === 0
      ? []
      : [...currentByStudent.entries()]
          .map(([studentId, m]) => {
            const currentAbsences = m.get("ABSENT") ?? 0
            const previousAbsences = prevByStudent.get(studentId)?.get("ABSENT") ?? 0
            return {
              studentId,
              fullName: infoById.get(studentId)?.fullName ?? studentId,
              fullNameAr: infoById.get(studentId)?.fullNameAr ?? null,
              ...classLabelOf(studentId),
              currentAbsences,
              previousAbsences,
              delta: currentAbsences - previousAbsences,
            }
          })
          .filter((row) => row.currentAbsences >= MIN_ABSENT_FOR_RISING && row.delta > 0)
          .sort((a, b) => b.delta - a.delta || b.currentAbsences - a.currentAbsences || a.fullName.localeCompare(b.fullName))
          .slice(0, 10)

  return {
    period,
    previousPeriod: prev,
    countedSessions: sessions.length,
    previousSessions: previousSessionsCount,
    current: { counts: currentCounts, pct: currentPct },
    previous: { counts: previousCounts, pct: previousPct },
    deltaPct: currentPct !== null && previousPct !== null ? Math.round((currentPct - previousPct) * 10) / 10 : null,
    classes: classRows,
    weekdays,
    months,
    frequentLateness,
    risingAbsences,
  }
}

/** The shaped payload for a scope with no classes (e.g. a teacher who does
 * not teach any class this year) — everything empty, nothing to see. */
export function emptyAnalytics(period: AttendancePeriod): AttendanceAnalyticsResult {
  const zero = { records: 0, present: 0, late: 0, absent: 0, excused: 0 }
  return {
    period,
    previousPeriod: previousPeriod(period),
    countedSessions: 0,
    previousSessions: 0,
    current: { counts: zero, pct: null },
    previous: { counts: zero, pct: null },
    deltaPct: null,
    classes: [],
    weekdays: [],
    months: [],
    frequentLateness: [],
    risingAbsences: [],
  }
}

/** Per-student rows for the CSV export (attendance:export). */
export async function attendanceStudentSummary(period: AttendancePeriod, classRoomIds: string[] | null): Promise<AttendanceStudentRow[]> {
  const scope = classRoomIds && classRoomIds.length > 0 ? classRoomIds : null
  const sessions = await loadSessions(period, scope)
  const counts = await recordCountsByStudent(sessions.map((s) => s.id))

  const students = await db.student.findMany({
    where: { id: { in: counts.map((r) => r.studentId) } },
    select: {
      id: true,
      fullName: true,
      fullNameAr: true,
      studentNo: true,
      currentClass: { select: { id: true, name: true, nameAr: true } },
    },
  })
  const infoById = new Map(students.map((s) => [s.id, s]))
  const n = (v: bigint | number) => Number(v)

  const byStudent = new Map<string, Map<string, number>>()
  for (const r of counts) {
    const m = byStudent.get(r.studentId) ?? new Map<string, number>()
    m.set(r.status, (m.get(r.status) ?? 0) + n(r._count._all))
    byStudent.set(r.studentId, m)
  }

  return [...byStudent.entries()]
    .map(([studentId, m]) => {
      const rows = [...m.entries()].map(([status, count]) => ({ status, n: count }))
      const countsOfStudent = countsOf(rows)
      const info = infoById.get(studentId)
      const cls = info?.currentClass
      return {
        studentId,
        fullName: info?.fullName ?? studentId,
        fullNameAr: info?.fullNameAr ?? null,
        studentNo: info?.studentNo ?? "",
        classRoomId: cls?.id ?? "",
        className: cls?.name ?? "—",
        classNameAr: cls?.nameAr ?? "—",
        counts: countsOfStudent,
        pct: attendancePct(countsOfStudent),
      }
    })
    .sort((a, b) => a.className.localeCompare(b.className) || a.fullName.localeCompare(b.fullName))
}
