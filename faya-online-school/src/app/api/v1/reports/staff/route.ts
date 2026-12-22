import { db } from "@/lib/prisma"
import { guard, isGuardFailure, handle } from "@/lib/api"
import { toCsv } from "@/lib/csv"
import { logAudit, getClientIp } from "@/lib/audit"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "staff:read")
    if (isGuardFailure(g)) return g.response

    const employees = await db.employee.findMany({ orderBy: { employeeNo: "asc" }, include: { department: true } })

    const rows = employees.map((e) => [
      e.employeeNo,
      e.fullName,
      e.fullNameAr ?? "",
      e.position,
      e.department?.name ?? "",
      e.isTeacher ? "yes" : "no",
      e.phone ?? "",
      e.email ?? "",
      e.status,
    ])

    const csv = toCsv(["Employee ID", "Name", "Name (Arabic)", "Position", "Department", "Teacher", "Phone", "Email", "Status"], rows)
    await logAudit({ userId: g.session.sub, action: "EXPORT", entity: "Employee", meta: { count: rows.length }, ip: getClientIp(req) })

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="faya-staff-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    })
  })
}
