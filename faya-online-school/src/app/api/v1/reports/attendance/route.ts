import { db } from "@/lib/prisma"
import { guard, isGuardFailure, handle } from "@/lib/api"
import { toCsv } from "@/lib/csv"
import { logAudit, getClientIp } from "@/lib/audit"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:export")
    if (isGuardFailure(g)) return g.response

    const since = new Date()
    since.setDate(since.getDate() - 30)
    since.setHours(0, 0, 0, 0)

    const students = await db.student.findMany({ where: { status: "ACTIVE" }, orderBy: { studentNo: "asc" } })
    const grouped = await db.attendanceRecord.groupBy({
      by: ["studentId", "status"],
      where: { session: { date: { gte: since } } },
      _count: { _all: true },
    })

    const byStudent = new Map<string, Record<string, number>>()
    for (const row of grouped) {
      const entry = byStudent.get(row.studentId) ?? { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 }
      entry[row.status] = row._count._all
      byStudent.set(row.studentId, entry)
    }

    const rows = students.map((s) => {
      const c = byStudent.get(s.id) ?? { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 }
      const total = c.PRESENT + c.ABSENT + c.LATE + c.EXCUSED
      const rate = total > 0 ? Math.round(((c.PRESENT + c.LATE) / total) * 100) : 0
      return [s.studentNo, s.fullName, c.PRESENT, c.ABSENT, c.LATE, c.EXCUSED, `${rate}%`]
    })

    const csv = toCsv(["Student ID", "Name", "Present (30d)", "Absent", "Late", "Excused", "Rate"], rows)
    await logAudit({ userId: g.session.sub, action: "EXPORT", entity: "Attendance", meta: { count: rows.length }, ip: getClientIp(req) })

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="faya-attendance-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    })
  })
}
