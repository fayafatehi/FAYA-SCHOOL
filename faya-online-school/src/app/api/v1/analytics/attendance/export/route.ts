import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherClassRoomIds } from "@/lib/portal"
import { attendanceStudentSummary, type AttendancePeriod } from "@/lib/attendance-analytics"
import { toCsv } from "@/lib/csv"
import { toDateString } from "@/lib/utils"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * GET /api/v1/analytics/attendance/export?from=YYYY-MM-DD&to=YYYY-MM-DD
 * CSV of the per-student attendance summary for the period. attendance:export
 * only (teachers hold attendance:read but not attendance:export), and the
 * rows go through src/lib/csv.ts, so exported text can never run as a
 * spreadsheet formula.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:export")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    // Defaults in the server's LOCAL time, like the sessions themselves.
    const today = toDateString(new Date())
    const from = url.searchParams.get("from") ?? toDateString(new Date(Date.now() - 29 * 86_400_000))
    const to = url.searchParams.get("to") ?? today
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) return fail("VALIDATION_ERROR", "from and to must be YYYY-MM-DD", 422)
    if (from > to) return fail("VALIDATION_ERROR", "from must be on or before to", 422)

    let classRoomIds: string[] | null = null
    const classRoomId = url.searchParams.get("classRoomId")
    if (classRoomId) classRoomIds = [classRoomId]

    // Defence in depth: attendance:export holders are staff; a teacher with
    // the right (unlikely) still only ever exports their own classes.
    const isAdminish = g.session.roles.some((r) => ["SUPER_ADMIN", "SCHOOL_ADMIN", "ACADEMIC_MANAGER", "PRINCIPAL"].includes(r))
    if (!isAdminish) {
      const employee = await db.employee.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      if (employee) {
        const mine = await getTeacherClassRoomIds(employee.id)
        classRoomIds = classRoomId && mine.includes(classRoomId) ? [classRoomId] : mine
        if (classRoomIds && classRoomIds.length === 0) {
          return ok({ csv: "", rows: 0 })
        }
      } else {
        return fail("FORBIDDEN", "No staff profile linked", 403)
      }
    }

    const period: AttendancePeriod = { from, to }
    const rows = await attendanceStudentSummary(period, classRoomIds)

    const csv = toCsv(
      ["studentNo", "fullName", "fullNameAr", "class", "sessions", "present", "late", "absent", "excused", "attendanceRate"],
      rows.map((r) => [
        r.studentNo,
        r.fullName,
        r.fullNameAr ?? "",
        r.className,
        r.counts.records,
        r.counts.present,
        r.counts.late,
        r.counts.absent,
        r.counts.excused,
        r.pct ?? "no data",
      ])
    )

    await logAudit({
      userId: g.session.sub,
      action: "EXPORT",
      entity: "AttendanceAnalytics",
      entityId: `${from}..${to}`,
      meta: { rows: rows.length },
      ip: getClientIp(req),
    })

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="attendance-${from}-to-${to}.csv"`,
        "Cache-Control": "private, no-store",
      },
    })
  })
}
