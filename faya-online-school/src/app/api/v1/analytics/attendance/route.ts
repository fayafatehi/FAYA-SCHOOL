import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { getTeacherClassRoomIds } from "@/lib/portal"
import { attendanceAnalytics, emptyAnalytics, type AttendancePeriod } from "@/lib/attendance-analytics"
import { toDateString } from "@/lib/utils"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * GET /api/v1/analytics/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD&classRoomId=…
 * FUT-08 part 2 — attendance by class, weekday and month, compared with the
 * previous period of the same length, frequent lateness and students whose
 * absences are rising. attendance:read only; TEACHERS see their own classes;
 * parents and students hold no attendance:read and are refused by the guard.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    // Defaults in the server's LOCAL time (toDateString), not UTC — the
    // sessions are saved as local midnight, and near midnight toISOString
    // would name the wrong day.
    const today = toDateString(new Date())
    const from = url.searchParams.get("from") ?? toDateString(new Date(Date.now() - 29 * 86_400_000))
    const to = url.searchParams.get("to") ?? today
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) return fail("VALIDATION_ERROR", "from and to must be YYYY-MM-DD", 422)
    if (from > to) return fail("VALIDATION_ERROR", "from must be on or before to", 422)

    const period: AttendancePeriod = { from, to }
    let classRoomIds: string[] | null = null
    const classRoomId = url.searchParams.get("classRoomId")
    if (classRoomId) classRoomIds = [classRoomId]

    // A teacher who is not school management sees only the classes they teach.
    const isAdminish = g.session.roles.some((r) => ["SUPER_ADMIN", "SCHOOL_ADMIN", "ACADEMIC_MANAGER", "PRINCIPAL"].includes(r))
    if (!isAdminish) {
      const employee = await db.employee.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      if (employee) {
        const mine = await getTeacherClassRoomIds(employee.id)
        classRoomIds = classRoomId && mine.includes(classRoomId) ? [classRoomId] : mine
        if (classRoomIds && classRoomIds.length === 0) {
          return ok(emptyAnalytics(period))
        }
      } else {
        return fail("FORBIDDEN", "No staff profile linked", 403)
      }
    }

    const data = await attendanceAnalytics(period, classRoomIds)

    return ok(data)
  })
}
