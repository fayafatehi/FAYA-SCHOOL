import { db } from "@/lib/prisma"
import { guard, isGuardFailure, handle } from "@/lib/api"
import { toCsv } from "@/lib/csv"
import { logAudit, getClientIp } from "@/lib/audit"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "students:export")
    if (isGuardFailure(g)) return g.response

    const students = await db.student.findMany({
      orderBy: { studentNo: "asc" },
      include: { currentClass: true, guardians: { include: { guardian: true }, where: { isPrimary: true } } },
    })

    const rows = students.map((s) => [
      s.studentNo,
      s.fullName,
      s.fullNameAr ?? "",
      s.gender,
      s.status,
      s.currentClass?.name ?? "",
      s.guardians[0]?.guardian.phone ?? "",
      s.enrolledAt ? s.enrolledAt.toISOString().slice(0, 10) : "",
    ])

    const csv = toCsv(["Student ID", "Name", "Name (Arabic)", "Gender", "Status", "Class", "Guardian Phone", "Enrolled"], rows)
    await logAudit({ userId: g.session.sub, action: "EXPORT", entity: "Student", meta: { count: rows.length }, ip: getClientIp(req) })

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="faya-students-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    })
  })
}
