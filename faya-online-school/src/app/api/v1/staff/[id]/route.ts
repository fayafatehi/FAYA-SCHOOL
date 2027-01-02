import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { searchNameOnly } from "@/lib/name-search"
import { logAudit, getClientIp } from "@/lib/audit"
import { terminationProblem } from "@/lib/role-rules"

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

/**
 * S1: what remains assigned to this teacher after they leave. The classes and
 * timetable slots are REPORTED, never reassigned — the school decides who takes
 * them. Homeroom classes, the class-subjects they teach and the timetable
 * lessons built on those subjects.
 */
async function remainingTeaching(employeeId: string) {
  const [homeroomClasses, classSubjects] = await Promise.all([
    db.classRoom.findMany({
      where: { homeroomTeacherId: employeeId },
      select: { id: true, name: true, nameAr: true },
      orderBy: { name: "asc" },
    }),
    db.classSubject.findMany({
      where: { teacherId: employeeId },
      select: {
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { id: true, name: true, nameAr: true } },
        timetable: { select: { dayOfWeek: true, startTime: true, endTime: true }, orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
      },
      orderBy: { id: "asc" },
    }),
  ])
  return {
    homeroomClasses,
    classSubjects: classSubjects.map((cs) => ({
      classRoomId: cs.classRoom.id,
      classRoom: cs.classRoom.name,
      classRoomAr: cs.classRoom.nameAr,
      subjectId: cs.subject.id,
      subject: cs.subject.name,
      subjectAr: cs.subject.nameAr,
      slots: cs.timetable,
    })),
  }
}

/**
 * S1: when an employee becomes TERMINATED their account is closed in the same
 * transaction — isActive false, the calendar token cleared, push subscriptions
 * deleted. An employee who is also a parent or a student here keeps the account
 * (the family side must keep working) but loses every staff role and keeps
 * only PARENT or STUDENT. Setting the person back to ACTIVE never reopens the
 * account; an administrator does that on the Users screen and gives roles back.
 * The caller has already applied the role rules (nobody ends their own
 * employment; only a super administrator ends a super administrator's).
 * Returns what was done so the audit line can say that something changed.
 */
async function closeLeaverAccount(tx: Prisma.TransactionClient, userId: string) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      isActive: true,
      guardian: { select: { id: true } },
      student: { select: { id: true } },
      roles: { select: { role: { select: { key: true } } } },
    },
  })
  if (!user) return null
  const roleKeys = user.roles.map((r) => r.role.key)
  const familyRoles: string[] = roleKeys.filter((k) => k === "PARENT" || k === "STUDENT")
  const hasFamilyProfile = !!user.guardian || !!user.student

  if (hasFamilyProfile) {
    if (roleKeys.length !== familyRoles.length) {
      await tx.userRole.deleteMany({
        where: { userId, role: { key: { notIn: ["PARENT", "STUDENT"] } } },
      })
    }
    return { accountAction: "staff-roles-removed" as const, removedRoles: roleKeys.filter((k) => !familyRoles.includes(k)) }
  }

  await tx.user.update({ where: { id: userId }, data: { isActive: false, calendarToken: null } })
  await tx.pushSubscription.deleteMany({ where: { userId } })
  return { accountAction: "closed" as const, removedRoles: [] as string[] }
}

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

    const existing = await db.employee.findUnique({
      where: { id },
      select: { fullName: true, fullNameAr: true, status: true, userId: true, user: { select: { isActive: true, roles: { select: { role: { select: { key: true } } } } } } },
    })
    if (!existing) return fail("NOT_FOUND", "Employee not found", 404)

    // S6.8: close the account only when the status CHANGES to TERMINATED. A
    // form saved with an unchanged TERMINATED status (fixing a phone, say)
    // must never close an account an administrator opened again. The
    // prisma/changes leaver script takes care of the pre-repair leavers.
    const ending = body.status === "TERMINATED" && existing.status !== "TERMINATED"
    if (ending) {
      const problem = terminationProblem(g.session, existing.user?.roles.map((r) => r.role.key) ?? [], existing.userId)
      if (problem) return fail("FORBIDDEN", problem, 403)
    }

    const data: Record<string, unknown> = {}
    for (const k of ["fullName", "fullNameAr", "gender", "position", "departmentId", "qualification", "specialization", "phone", "email", "isTeacher", "status"] as const) {
      if (body[k] !== undefined) {
        data[k] = (k === "fullNameAr" || k === "gender" || k === "departmentId" || k === "qualification" || k === "specialization" || k === "phone" || k === "email") && body[k] === "" ? null : body[k]
      }
    }
    if (body.fullName !== undefined || body.fullNameAr !== undefined) {
      Object.assign(data, searchNameOnly({ fullName: body.fullName ?? existing.fullName, fullNameAr: body.fullNameAr ?? existing.fullNameAr }))
    }
    if (body.hireDate) data.hireDate = new Date(body.hireDate)

    let accountAction: string | null = null
    const employee = await db.$transaction(async (tx) => {
      const updated = await tx.employee.update({ where: { id }, data })
      if (ending && existing.userId) {
        const closed = await closeLeaverAccount(tx, existing.userId)
        accountAction = closed?.accountAction ?? null
      }
      return updated
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Employee",
      entityId: id,
      meta: { fields: Object.keys(data), accountAction },
      ip: getClientIp(req),
    })

    return ok({ id: employee.id, ...(ending ? { affectedTeaching: await remainingTeaching(id) } : {}) })
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "staff:delete")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const employee = await db.employee.findUnique({
      where: { id },
      select: { userId: true, status: true, employeeNo: true, user: { select: { roles: { select: { role: { select: { key: true } } } } } } },
    })
    if (!employee) return fail("NOT_FOUND", "Employee not found", 404)

    const problem = terminationProblem(g.session, employee.user?.roles.map((r) => r.role.key) ?? [], employee.userId)
    if (problem) return fail("FORBIDDEN", problem, 403)

    let accountAction: string | null = null
    await db.$transaction(async (tx) => {
      // Soft delete: keep payroll and academic assignment history.
      await tx.employee.update({ where: { id }, data: { status: "TERMINATED", isTeacher: false } })
      if (employee.userId) {
        const closed = await closeLeaverAccount(tx, employee.userId)
        accountAction = closed?.accountAction ?? null
      }
    })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Employee",
      entityId: id,
      meta: { employeeNo: employee.employeeNo, mode: "soft", accountAction },
      ip: getClientIp(req),
    })

    return ok({ id, mode: "soft", affectedTeaching: await remainingTeaching(id) })
  })
}
