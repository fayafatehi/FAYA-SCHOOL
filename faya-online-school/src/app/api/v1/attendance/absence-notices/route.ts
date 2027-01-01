// K4: "Try again" for the failed absence messages of one day.
//
// POST /api/v1/attendance/absence-notices — body { date } — re-sends the
// FAILED notices of that school day (attendance:mark) and answers with the
// same counts the attendance screen shows. PENDING rows are sent too, so a
// save whose sender crashed recovers here. NOT_CONNECTED stays
// NOT_CONNECTED until the school connects a provider.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { sendPendingAbsenceNotices, noticeOutcomeCounts, todayInTimezone } from "@/lib/absence-notices"
import { getTeacherClassRoomIds } from "@/lib/portal"

const retrySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), classRoomId: z.string().max(64).optional() })

/** L2.7: a teacher who is not also an administrator gets the class on the
 *  screen (classRoomId), and only a class they teach; without one, the
 *  classes they teach. Other staff who may mark attendance get the whole
 *  school. undefined = everybody, null = not their class. */
async function scopeStudentIds(userId: string, roles: string[], classRoomId: string | null): Promise<string[] | undefined | null> {
  if (!roles.includes("TEACHER") || roles.includes("SCHOOL_ADMIN") || roles.includes("PRINCIPAL")) return undefined
  const employee = await db.employee.findUnique({ where: { userId }, select: { id: true } })
  const own = employee ? await getTeacherClassRoomIds(employee.id) : []
  if (classRoomId && !own.includes(classRoomId)) return null
  const classRoomIds = classRoomId ? [classRoomId] : own
  if (classRoomIds.length === 0) return []
  // The same rule the roster uses: an ACTIVE enrollment in the class, never
  // the denormalized currentClassRoomId pointer.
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
    const scoped = await scopeStudentIds(g.session.sub, g.session.roles, body.classRoomId ?? null)
    if (scoped === null) return fail("FORBIDDEN", "You can only see the messages of your own classes", 403)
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
    const scoped = await scopeStudentIds(g.session.sub, g.session.roles, url.searchParams.get("classRoomId"))
    if (scoped === null) return fail("FORBIDDEN", "You can only see the messages of your own classes", 403)
    const school = await db.school.findFirst({ select: { id: true, timezone: true } })
    const dateParam = url.searchParams.get("date") ?? ""
    // L2.8: no date means the school's current day, in the school's time
    // zone, never the server's.
    const day = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayInTimezone(new Date(), school?.timezone ?? "Asia/Aden")
    return ok({ notices: await noticeOutcomeCounts(school?.id ?? "", new Date(`${day}T00:00:00`), scoped) })
  })
}
