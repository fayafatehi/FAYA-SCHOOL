// Absence history for a child (parent) or self (student): monthly aggregates
// for the last N months + the latest raw attendance records.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { attendancePercentage } from "@/lib/promotion"
import { getParentChildren, isChildOfParent } from "@/lib/portal"

/** GET /api/v1/portal/absences?studentId=&months=3 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const isParent = roles.includes("PARENT")
    const isStudent = roles.includes("STUDENT")
    if (!isParent && !isStudent) {
      return fail("FORBIDDEN", "Parent or student access only", 403)
    }

    const url = new URL(req.url)
    const months = Math.min(12, Math.max(1, Number(url.searchParams.get("months")) || 3))
    const studentIdParam = url.searchParams.get("studentId") || ""

    let studentId: string
    let student: { id: string; fullName: string; fullNameAr: string | null; studentNo: string }

    if (isStudent) {
      const self = await db.student.findUnique({
        where: { userId: g.session.sub },
        select: { id: true, fullName: true, fullNameAr: true, studentNo: true },
      })
      if (!self) return fail("FORBIDDEN", "No student profile linked", 403)
      if (studentIdParam && studentIdParam !== self.id) {
        return fail("FORBIDDEN", "Students can only view their own absences", 403)
      }
      studentId = self.id
      student = self
    } else {
      const children = await getParentChildren(g.session.sub)
      if (children.length === 0) {
        return fail("NOT_FOUND", "No children linked to this account", 404)
      }
      // Default: first (primary) child.
      const targetId = studentIdParam || children[0].studentId
      if (!isChildOfParent(children, targetId)) {
        return fail("FORBIDDEN", "Student is not your child", 403)
      }
      const child = children.find((c) => c.studentId === targetId)
      studentId = targetId
      student = {
        id: child!.studentId,
        fullName: child!.fullName,
        fullNameAr: child!.fullNameAr,
        studentNo: child!.studentNo,
      }
    }

    // Window: first day of the month (months - 1) months ago .. now.
    const now = new Date()
    const windowStart = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1)

    const records = await db.attendanceRecord.findMany({
      where: { studentId, session: { date: { gte: windowStart } } },
      orderBy: { session: { date: "desc" } },
      include: { session: { select: { date: true } } },
    })

    const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`

    // One bucket per month in the window (ascending), zero-filled.
    const monthly = new Map(
      Array.from({ length: months }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - (months - 1) + i, 1)
        return [monthKey(d), { month: monthKey(d), present: 0, late: 0, absent: 0, excused: 0 }]
      })
    )
    for (const r of records) {
      const bucket = monthly.get(monthKey(r.session.date))
      if (!bucket) continue
      if (r.status === "PRESENT") bucket.present++
      else if (r.status === "LATE") bucket.late++
      else if (r.status === "ABSENT") bucket.absent++
      else if (r.status === "EXCUSED") bucket.excused++
    }

    return ok({
      student: {
        studentId: student.id,
        fullName: student.fullName,
        fullNameAr: student.fullNameAr,
        studentNo: student.studentNo,
      },
      monthly: [...monthly.values()].map((m) => ({
        ...m,
        rate: attendancePercentage(m.present + m.late, m.present + m.late + m.absent + m.excused, m.excused),
      })),
      records: records.slice(0, 20).map((r) => ({
        date: r.session.date,
        status: r.status,
        minutesLate: r.minutesLate,
        absenceReason: r.absenceReason,
        approvalStatus: r.approvalStatus,
      })),
    })
  })
}
