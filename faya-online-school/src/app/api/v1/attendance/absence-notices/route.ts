// K4: "Try again" for the failed absence messages of one day.
//
// POST /api/v1/attendance/absence-notices — body { date } — re-sends the
// FAILED notices of that school day (attendance:mark) and answers with the
// same counts the attendance screen shows. PENDING rows are sent too, so a
// save whose sender crashed recovers here. NOT_CONNECTED stays
// NOT_CONNECTED until the school connects a provider.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { sendPendingAbsenceNotices, noticeOutcomeCounts, todayInTimezone } from "@/lib/absence-notices"
import { getTeacherClassRoomIds } from "@/lib/portal"

const retrySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })

/** L2.7: a teacher who is not also an administrator is scoped to their own
 *  classes — the counts and the retry never cross classes. The answer is
 *  undefined for school-wide staff, or the student ids of their classes. */
async function teacherScopeStudentIds(userId: string, roles: string[]): Promise<string[] | undefined> {
  if (!roles.includes("TEACHER") || roles.includes("SCHOOL_ADMIN") || roles.includes("PRINCIPAL")) return undefined
  const employee = await db.employee.findUnique({ where: { userId }, select: { id: true } })
  if (!employee) return []
  const classRoomIds = await getTeacherClassRoomIds(employee.id)
  if (classRoomIds.length === 0) return []
  // The same rule the roster uses: an ACTIVE enrollment in the teacher's
  // class, never the denormalized currentClassRoomId pointer.
  const students = await db.enrollment.findMany({ where: { classRoomId: { in: classRoomIds }, status: "ACTIVE" }, select: { studentId: true } })
  return students.map((s) => s.studentId)
}

/** POST /api/v1/attendance/absence-notices */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response

    const body = retrySchema.parse(await req.json())
    const date = new Date(`${body.date}T00:00:00`)
    const school = await db.school.findFirst({ select: { id: true } })
    if (!school) return ok({ told: 0, notReached: 0, failed: 0 })
    const scoped = await teacherScopeStudentIds(g.session.sub, g.session.roles)
    const studentFilter = scoped ? { studentId: { in: scoped } } : {}

    // PENDING + FAILED are sent again; NOT_CONNECTED is not (nothing would
    // change until a provider is connected). A row stuck SENDING belonged to
    // a sender that died — its claim is older than ten minutes, so it is
    // taken back here too (L2.5).
    await db.absenceNotice.updateMany({
      where: { schoolId: school.id, date, status: "FAILED", ...studentFilter },
      data: { status: "PENDING", error: null },
    })
    await db.absenceNotice.updateMany({
      where: { schoolId: school.id, date, status: "SENDING", claimedAt: { lt: new Date(Date.now() - 10 * 60_000) }, ...studentFilter },
      data: { status: "PENDING", claimedAt: null, error: "reclaimed after a crashed sender" },
    })
    // L2.5: the send runs, then the counts answer.
    const summary = await sendPendingAbsenceNotices(school.id, date, new Date(), body.date, scoped)
    const counts = await noticeOutcomeCounts(school.id, date, scoped)
    return ok({ notices: { ...summary, ...counts } })
  })
}

/** GET /api/v1/attendance/absence-notices?date=YYYY-MM-DD — the counts for
 *  the attendance screen, without phone numbers. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const dateParam = url.searchParams.get("date") ?? ""
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      // L2.8: no date means the school's CURRENT DAY — computed in the
      // school's time zone, never the server's.
      const school = await db.school.findFirst({ select: { id: true, timezone: true } })
      const today = todayInTimezone(new Date(), school?.timezone ?? "Asia/Aden")
      const scoped = await teacherScopeStudentIds(g.session.sub, g.session.roles)
      const counts = await noticeOutcomeCounts(school?.id ?? "", new Date(`${today}T00:00:00`), scoped)
      return ok({ notices: counts })
    }
    const scoped = await teacherScopeStudentIds(g.session.sub, g.session.roles)
    const counts = await noticeOutcomeCounts((await db.school.findFirst({ select: { id: true } }))?.id ?? "", new Date(`${dateParam}T00:00:00`), scoped)
    return ok({ notices: counts })
  })
}
