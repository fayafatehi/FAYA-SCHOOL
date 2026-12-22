import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const saveSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  records: z
    .array(
      z.object({
        employeeId: z.string(),
        status: z.enum(["PRESENT", "ABSENT", "LATE", "LEAVE", "REMOTE"]),
        checkInAt: z.string().optional().or(z.literal("")), // "HH:mm"
        checkOutAt: z.string().optional().or(z.literal("")),
        note: z.string().trim().max(200).optional().or(z.literal("")),
      })
    )
    .min(1),
})

function withTime(dateStr: string, hhmm?: string, fallbackHour?: number): Date | null {
  const base = new Date(`${dateStr}T00:00:00`)
  if (hhmm) {
    const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10))
    if (!Number.isNaN(h) && !Number.isNaN(m)) {
      base.setHours(h, m, 0, 0)
      return base
    }
  }
  if (fallbackHour !== undefined) {
    base.setHours(fallbackHour, 0, 0, 0)
    return base
  }
  return null
}

/** GET /api/v1/staff-attendance?date=YYYY-MM-DD — roster with existing records (hr:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "hr:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const dateStr = url.searchParams.get("date") ?? new Date().toISOString().slice(0, 10)
    const date = new Date(`${dateStr}T00:00:00`)

    const employees = await db.employee.findMany({
      where: { status: "ACTIVE" },
      include: { user: { select: { email: true } }, department: true },
      orderBy: { fullName: "asc" },
    })
    const records = await db.employeeAttendance.findMany({ where: { date } })
    const byEmployee = new Map(records.map((r) => [r.employeeId, r]))

    return ok({
      date: dateStr,
      items: employees.map((e) => {
        const r = byEmployee.get(e.id)
        return {
          employeeId: e.id,
          employeeNo: e.employeeNo,
          fullName: e.fullName,
          fullNameAr: e.fullNameAr,
          position: e.position,
          isTeacher: e.isTeacher,
          department: e.department ? { name: e.department.name, nameAr: e.department.nameAr } : null,
          record: r
            ? { status: r.status, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, note: r.note }
            : null,
        }
      }),
    })
  })
}

/** POST /api/v1/staff-attendance — save a day's staff attendance (hr:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response
    const body = saveSchema.parse(await req.json())

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const date = new Date(`${body.date}T00:00:00`)
    let saved = 0
    for (const r of body.records) {
      const emp = await db.employee.findUnique({ where: { id: r.employeeId } })
      if (!emp) continue
      const data = {
        status: r.status,
        checkInAt: r.status === "ABSENT" || r.status === "LEAVE" ? null : withTime(body.date, r.checkInAt, 8),
        checkOutAt: r.status === "ABSENT" || r.status === "LEAVE" ? null : withTime(body.date, r.checkOutAt, 15),
        note: r.note || null,
      }
      await db.employeeAttendance.upsert({
        where: { employeeId_date: { employeeId: r.employeeId, date } },
        create: { schoolId: school.id, employeeId: r.employeeId, date, ...data },
        update: data,
      })
      saved++
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "EmployeeAttendance",
      meta: { date: body.date, records: saved },
      ip: getClientIp(req),
    })

    return ok({ saved })
  })
}
