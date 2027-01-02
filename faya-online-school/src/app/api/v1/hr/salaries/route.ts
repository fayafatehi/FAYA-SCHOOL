import { z } from "zod"

import { db } from "@/lib/prisma"
import { numberTerms, searchNameFilter } from "@/lib/name-search"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const CONTRACT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT"] as const

const updateSchema = z.object({
  items: z.array(
    z.object({
      employeeId: z.string().min(1),
      basicSalary: z.number().min(0).max(10_000_000).nullable(),
      contractType: z.enum(CONTRACT_TYPES).nullable(),
    })
  ),
})

/** GET /api/v1/hr/salaries?search&departmentId — ACTIVE employees with salary info (hr:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "hr:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url, 100)
    const departmentId = url.searchParams.get("departmentId") ?? ""

    const where = {
      status: "ACTIVE",
      departmentId: departmentId || undefined,
      ...(p.search
        ? {
            OR: [
              ...numberTerms(p.search).map((term) => ({ employeeNo: term })),
              { fullName: { contains: p.search } },
              { fullNameAr: { contains: p.search } },
              { position: { contains: p.search } },
              ...(searchNameFilter(p.search) ? [searchNameFilter(p.search)!] : []),
            ],
          }
        : {}),
    }

    const [total, rows] = await Promise.all([
      db.employee.count({ where }),
      db.employee.findMany({
        where,
        orderBy: { employeeNo: "asc" },
        skip: p.skip,
        take: p.take,
        include: { department: { select: { name: true, nameAr: true } } },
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
        department: e.department
          ? { name: e.department.name, nameAr: e.department.nameAr }
          : null,
        basicSalary: e.basicSalary ?? null,
        contractType: e.contractType ?? null,
      })),
    })
  })
}

/** PATCH /api/v1/hr/salaries — bulk-update basic salary / contract type (hr:manage). */
export async function PATCH(req: Request) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response

    const body = updateSchema.parse(await req.json())
    if (body.items.length === 0) return ok({ count: 0 })

    const ids = [...new Set(body.items.map((i) => i.employeeId))]
    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const employees = await db.employee.findMany({
      where: { id: { in: ids }, schoolId: school.id },
      select: { id: true },
    })
    if (employees.length !== ids.length) {
      return fail("VALIDATION_ERROR", "Some employees were not found", 422)
    }

    await db.$transaction(
      body.items.map((item) =>
        db.employee.update({
          where: { id: item.employeeId },
          data: {
            basicSalary: item.basicSalary,
            contractType: item.contractType,
          },
        })
      )
    )

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Employee",
      entityId: null,
      meta: { count: body.items.length, fields: ["basicSalary", "contractType"] },
      ip: getClientIp(req),
    })

    return ok({ count: body.items.length })
  })
}
