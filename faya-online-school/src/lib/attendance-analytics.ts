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
// Everything is aggregated with SQL GROUP BY / COUNT — no record rows are
// loaded into the application. The date expressions differ between SQLite
// (epoch-millisecond integers, Prisma's storage) and PostgreSQL
// (timestamp columns), so both dialects are covered.

import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"

export interface AttendancePeriod {
  from: string // "YYYY-MM-DD" (inclusive, UTC day)
  to: string // "YYYY-MM-DD" (inclusive, UTC day)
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
  dayOfWeek: number // 0 = Sunday
  counts: AttendanceCounts
  pct: number | null
}

export interface AttendanceMonthRow {
  month: string // "YYYY-MM"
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

function epochMs(day: string, offsetDays = 0): number {
  const [y, m, d] = day.split("-").map(Number)
  return Date.UTC(y, m - 1, d + offsetDays)
}

/** The window of the same length immediately before the given period. Both
 * endpoints are inclusive: for 2026-12-01..2026-12-07 (7 days) it returns
 * 2026-11-24..2026-11-30 — never touching the current window. */
export function previousPeriod(period: AttendancePeriod): AttendancePeriod {
  const lenMs = epochMs(period.to) - epochMs(period.from) + 86_400_000 // inclusive length
  const prevToMs = epochMs(period.from) - 86_400_000 // the day right before the current window
  const prevFromMs = prevToMs + 86_400_000 - lenMs // walk back the same length
  return {
    from: new Date(prevFromMs).toISOString().slice(0, 10),
    to: new Date(prevToMs).toISOString().slice(0, 10),
  }
}

function dialect(): "sqlite" | "postgres" {
  const url = process.env.DATABASE_URL ?? ""
  return url.startsWith("file:") || url.startsWith("mongodb:") ? "sqlite" : "postgres"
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

/** One grouped aggregate over the period: class × weekday × month × status. */
async function loadCube(period: AttendancePeriod, classRoomIds: string[] | null) {
  const isSqlite = dialect() === "sqlite"
  const dowExpr = isSqlite
    ? Prisma.sql`CAST(strftime('%w', s.date / 1000, 'unixepoch') AS INTEGER)`
    : Prisma.sql`CAST(EXTRACT(DOW FROM s.date) AS INTEGER)`
  const monthExpr = isSqlite ? Prisma.sql`strftime('%Y-%m', s.date / 1000, 'unixepoch')` : Prisma.sql`to_char(s.date, 'YYYY-MM')`
  const fromMs = epochMs(period.from)
  const toMs = epochMs(period.to, 1)
  const rangeCond = isSqlite
    ? Prisma.sql`s.date >= ${fromMs} AND s.date < ${toMs}`
    : Prisma.sql`s.date >= ${period.from}::date AND s.date < (${period.to}::date + INTERVAL '1 day')`
  const classFilter =
    classRoomIds && classRoomIds.length > 0
      ? Prisma.sql`AND s.classRoomId IN (${Prisma.join(classRoomIds)})`
      : Prisma.empty

  return db.$queryRaw<{ classRoomId: string; dow: number; month: string; status: string; n: bigint }[]>`
    SELECT s.classRoomId AS classRoomId,
           ${dowExpr} AS dow,
           ${monthExpr} AS month,
           r.status AS status,
           COUNT(*) AS n
    FROM AttendanceRecord r
    JOIN AttendanceSession s ON s.id = r.sessionId
    WHERE s.status = 'SUBMITTED'
      AND ${rangeCond}
      ${classFilter}
    GROUP BY 1, 2, 3, 4
  `
}

async function loadStudentCube(period: AttendancePeriod, classRoomIds: string[] | null) {
  const isSqlite = dialect() === "sqlite"
  const fromMs = epochMs(period.from)
  const toMs = epochMs(period.to, 1)
  const rangeCond = isSqlite
    ? Prisma.sql`s.date >= ${fromMs} AND s.date < ${toMs}`
    : Prisma.sql`s.date >= ${period.from}::date AND s.date < (${period.to}::date + INTERVAL '1 day')`
  const classFilter =
    classRoomIds && classRoomIds.length > 0
      ? Prisma.sql`AND s.classRoomId IN (${Prisma.join(classRoomIds)})`
      : Prisma.empty

  return db.$queryRaw<{
    studentId: string
    fullName: string
    fullNameAr: string | null
    studentNo: string
    classRoomId: string
    status: string
    n: bigint
  }[]>`
    SELECT r.studentId AS studentId,
           st.fullName AS fullName,
           st.fullNameAr AS fullNameAr,
           st.studentNo AS studentNo,
           s.classRoomId AS classRoomId,
           r.status AS status,
           COUNT(*) AS n
    FROM AttendanceRecord r
    JOIN AttendanceSession s ON s.id = r.sessionId
    JOIN Student st ON st.id = r.studentId
    WHERE s.status = 'SUBMITTED'
      AND ${rangeCond}
      ${classFilter}
    GROUP BY 1, 2, 3, 4, 5, 6
  `
}

/**
 * The full analytics payload for one period. All counting happens in the
 * database (two GROUP BY queries); the application only shapes rows.
 */
export async function attendanceAnalytics(period: AttendancePeriod, classRoomIds: string[] | null): Promise<AttendanceAnalyticsResult> {
  const prev = previousPeriod(period)

  const [cube, prevCube, studentCube, prevStudentCube, sessionCount, classes] = await Promise.all([
    loadCube(period, classRoomIds),
    loadCube(prev, classRoomIds),
    loadStudentCube(period, classRoomIds),
    loadStudentCube(prev, classRoomIds),
    db.attendanceSession.count({
      where: {
        status: "SUBMITTED",
        date: { gte: new Date(epochMs(period.from)), lt: new Date(epochMs(period.to, 1)) },
        ...(classRoomIds && classRoomIds.length > 0 ? { classRoomId: { in: classRoomIds } } : {}),
      },
    }),
    db.classRoom.findMany({ select: { id: true, name: true, nameAr: true } }),
  ])

  const n = (v: bigint | number) => Number(v)
  const classNameById = new Map(classes.map((c) => [c.id, c]))

  // Overall
  const currentCounts = countsOf(cube.map((r) => ({ status: r.status, n: n(r.n) })))
  const previousCounts = countsOf(prevCube.map((r) => ({ status: r.status, n: n(r.n) })))
  const currentPct = attendancePct(currentCounts)
  const previousPct = attendancePct(previousCounts)

  // By class (name labels live in ClassRoom)
  const byClassKey = new Map<string, { status: string; n: number }[]>()
  for (const r of cube) {
    const arr = byClassKey.get(r.classRoomId) ?? []
    arr.push({ status: r.status, n: n(r.n) })
    byClassKey.set(r.classRoomId, arr)
  }
  const classRows: AttendanceClassRow[] = [...byClassKey.entries()]
    .map(([classRoomId, rows]) => {
      const counts = countsOf(rows)
      return {
        classRoomId,
        className: classNameById.get(classRoomId)?.name ?? classRoomId,
        classNameAr: classNameById.get(classRoomId)?.nameAr ?? classRoomId,
        counts,
        pct: attendancePct(counts),
      }
    })
    .sort((a, b) => (a.className < b.className ? -1 : a.className > b.className ? 1 : 0))

  // By weekday and by month
  const groupBy = (key: "dow" | "month") => {
    const map = new Map<string, { status: string; n: number }[]>()
    for (const r of cube) {
      const k = String(r[key])
      const arr = map.get(k) ?? []
      arr.push({ status: r.status, n: n(r.n) })
      map.set(k, arr)
    }
    return map
  }
  const weekdays: AttendanceWeekdayRow[] = [...groupBy("dow").entries()]
    .map(([k, rows]) => {
      const counts = countsOf(rows)
      return { dayOfWeek: Number(k), counts, pct: attendancePct(counts) }
    })
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
  const months: AttendanceMonthRow[] = [...groupBy("month").entries()]
    .map(([k, rows]) => {
      const counts = countsOf(rows)
      return { month: k, counts, pct: attendancePct(counts) }
    })
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))

  // Per student: frequent lateness and rising absences.
  const studentKey = (r: { studentId: string }) => r.studentId
  const studentRows = new Map<string, { info: (typeof studentCube)[number]; rows: { status: string; n: number }[] }>()
  for (const r of studentCube) {
    const entry = studentRows.get(studentKey(r)) ?? { info: r, rows: [] }
    entry.rows.push({ status: r.status, n: n(r.n) })
    studentRows.set(studentKey(r), entry)
  }
  const prevStudentRows = new Map<string, Map<string, number>>()
  for (const r of prevStudentCube) {
    const m = prevStudentRows.get(studentKey(r)) ?? new Map<string, number>()
    m.set(r.status, (m.get(r.status) ?? 0) + n(r.n))
    prevStudentRows.set(studentKey(r), m)
  }

  const classLabel = (classRoomId: string) => {
    const c = classNameById.get(classRoomId)
    return { className: c?.name ?? classRoomId, classNameAr: c?.nameAr ?? classRoomId }
  }

  const frequentLateness = [...studentRows.values()]
    .map((entry) => ({
      studentId: entry.info.studentId,
      fullName: entry.info.fullName,
      fullNameAr: entry.info.fullNameAr,
      ...classLabel(entry.info.classRoomId),
      late: entry.rows.filter((r) => r.status === "LATE").reduce((sum, r) => sum + r.n, 0),
    }))
    .filter((row) => row.late >= MIN_LATE_FOR_FREQUENT)
    .sort((a, b) => b.late - a.late || a.fullName.localeCompare(b.fullName))
    .slice(0, 10)

  const risingAbsences = [...studentRows.values()]
    .map((entry) => {
      const currentAbsences = entry.rows.filter((r) => r.status === "ABSENT").reduce((sum, r) => sum + r.n, 0)
      const previousAbsences = prevStudentRows.get(studentKey(entry.info))?.get("ABSENT") ?? 0
      return {
        studentId: entry.info.studentId,
        fullName: entry.info.fullName,
        fullNameAr: entry.info.fullNameAr,
        ...classLabel(entry.info.classRoomId),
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
    countedSessions: sessionCount,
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
  const cube = await loadStudentCube(period, classRoomIds)
  const classes = await db.classRoom.findMany({ select: { id: true, name: true, nameAr: true } })
  const classNameById = new Map(classes.map((c) => [c.id, c]))
  const n = (v: bigint | number) => Number(v)

  const byStudent = new Map<string, { info: (typeof cube)[number]; rows: { status: string; n: number }[] }>()
  for (const r of cube) {
    const entry = byStudent.get(r.studentId) ?? { info: r, rows: [] }
    entry.rows.push({ status: r.status, n: n(r.n) })
    byStudent.set(r.studentId, entry)
  }

  return [...byStudent.values()]
    .map(({ info, rows }) => {
      const counts = countsOf(rows)
      const c = classNameById.get(info.classRoomId)
      return {
        studentId: info.studentId,
        fullName: info.fullName,
        fullNameAr: info.fullNameAr,
        studentNo: info.studentNo,
        classRoomId: info.classRoomId,
        className: c?.name ?? info.classRoomId,
        classNameAr: c?.nameAr ?? info.classRoomId,
        counts,
        pct: attendancePct(counts),
      }
    })
    .sort((a, b) => a.className.localeCompare(b.className) || a.fullName.localeCompare(b.fullName))
}
