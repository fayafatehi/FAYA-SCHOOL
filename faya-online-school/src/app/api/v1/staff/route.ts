import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE", ""]).optional(),
  position: z.string().trim().min(2).max(80),
  departmentId: z.string().optional().or(z.literal("")),
  qualification: z.string().trim().max(120).optional().or(z.literal("")),
  specialization: z.string().trim().max(80).optional().or(z.literal("")),
  hireDate: z.string().min(8),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  isTeacher: z.boolean().default(false),
  status: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]).default("ACTIVE"),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "staff:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url)
    const teacherOnly = url.searchParams.get("teachers") === "1"

    const where = {
      isTeacher: teacherOnly ? true : undefined,
      OR: p.search ? [{ fullName: { contains: p.search } }, { fullNameAr: { contains: p.search } }, { employeeNo: { contains: p.search } }, { position: { contains: p.search } }] : undefined,
    }

    const [total, rows] = await Promise.all([
      db.employee.count({ where }),
      db.employee.findMany({
        where,
        orderBy: { employeeNo: "asc" },
        skip: p.skip,
        take: p.take,
        include: { department: true, user: { select: { email: true } } },
      }),
    ])

    return ok({
      meta: listMeta(total, p),
      items: rows.map((e) => ({
        id: e.id,
        employeeNo: e.employeeNo,
        fullName: e.fullName,
        fullNameAr: e.fullNameAr,
        position: e.position,
        department: e.department?.name ?? null,
        isTeacher: e.isTeacher,
        phone: e.phone,
        email: e.email ?? e.user?.email ?? null,
        status: e.status,
        hasLogin: !!e.userId,
      })),
    })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "staff:create")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return handle(async () => ok(null, 500))

    const count = await db.employee.count()
    const employeeNo = `FAYA-EMP-${String(count + 1).padStart(4, "0")}`

    const employee = await db.employee.create({
      data: {
        schoolId: school.id,
        employeeNo,
        fullName: body.fullName,
        fullNameAr: body.fullNameAr || null,
        gender: body.gender || null,
        position: body.position,
        departmentId: body.departmentId || null,
        qualification: body.qualification || null,
        specialization: body.specialization || null,
        hireDate: new Date(body.hireDate),
        phone: body.phone || null,
        email: body.email || null,
        isTeacher: body.isTeacher,
        status: body.status,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Employee",
      entityId: employee.id,
      meta: { employeeNo },
      ip: getClientIp(req),
    })

    return ok({ id: employee.id, employeeNo }, 201)
  })
}
