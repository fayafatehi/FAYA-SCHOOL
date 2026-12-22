import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE", ""]).optional(),
  position: z.string().trim().min(2).max(80).optional(),
  departmentId: z.string().optional().or(z.literal("")),
  qualification: z.string().trim().max(120).optional().or(z.literal("")),
  specialization: z.string().trim().max(80).optional().or(z.literal("")),
  hireDate: z.string().optional(),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  isTeacher: z.boolean().optional(),
  status: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]).optional(),
})

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "staff:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const employee = await db.employee.findUnique({
      where: { id },
      include: { department: true, homeroomClasses: { select: { id: true, name: true, nameAr: true } }, classSubjects: { include: { subject: true, classRoom: true } } },
    })
    if (!employee) return fail("NOT_FOUND", "Employee not found", 404)
    return ok(employee)
  })
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "staff:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const data: Record<string, unknown> = {}
    for (const k of ["fullName", "fullNameAr", "gender", "position", "departmentId", "qualification", "specialization", "phone", "email", "isTeacher", "status"] as const) {
      if (body[k] !== undefined) {
        data[k] = (k === "fullNameAr" || k === "gender" || k === "departmentId" || k === "qualification" || k === "specialization" || k === "phone" || k === "email") && body[k] === "" ? null : body[k]
      }
    }
    if (body.hireDate) data.hireDate = new Date(body.hireDate)

    const employee = await db.employee.update({ where: { id }, data })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Employee",
      entityId: id,
      meta: { fields: Object.keys(data) },
      ip: getClientIp(req),
    })

    return ok({ id: employee.id })
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "staff:delete")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const employee = await db.employee.findUnique({ where: { id } })
    if (!employee) return fail("NOT_FOUND", "Employee not found", 404)

    // Soft delete: keep payroll and academic assignment history.
    await db.employee.update({ where: { id }, data: { status: "TERMINATED", isTeacher: false } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Employee",
      entityId: id,
      meta: { employeeNo: employee.employeeNo, mode: "soft" },
      ip: getClientIp(req),
    })

    return ok({ id, mode: "soft" })
  })
}
