import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPermission } from "@/lib/rbac"
import { canReadStudent, studentAccess } from "@/lib/student-access"

// S3: bloodType and medicalNotes live ONLY on the health card route
// (students/[id]/health, health:read/manage, audit-logged). They never leave
// the server through this route any more — not even for privileged roles.

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE"]).optional(),
  dateOfBirth: z.string().optional(),
  nationality: z.string().trim().max(60).optional().or(z.literal("")),
  address: z.string().trim().max(200).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "APPLICANT", "GRADUATED", "SUSPENDED", "WITHDRAWN", "TRANSFERRED"]).optional(),
  classRoomId: z.string().optional().or(z.literal("")),
})

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({
      where: { id },
      include: {
        currentClass: { include: { gradeLevel: true, academicYear: true } },
        guardians: { include: { guardian: true } },
        enrollments: { include: { classRoom: { include: { gradeLevel: true } }, academicYear: true }, orderBy: { enrolledAt: "desc" } },
        invoices: { orderBy: { issueDate: "desc" }, select: { id: true, invoiceNo: true, status: true, total: true, paid: true, dueDate: true } },
      },
    })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    // Parents may only view their own children
    if (!canReadStudent(await studentAccess(g.session, "students:read"), id)) return fail("FORBIDDEN", "Not your child", 403)

    // S2: every guardian:read viewer sees THAT a guardian is blocked; only
    // guardians:manage sees the reason. Custody stays informational.
    const canManageGuardians = hasPermission(g.session.perms, "guardians:manage")

    // S3: the health fields are stripped before the answer leaves the server.
    const rest: Record<string, unknown> = { ...student }
    delete rest.bloodType
    delete rest.medicalNotes

    return ok({
      ...rest,
      guardians: student.guardians.map((sg) => ({
        id: sg.id,
        guardianId: sg.guardianId,
        isPrimary: sg.isPrimary,
        fullName: sg.guardian.fullName,
        fullNameAr: sg.guardian.fullNameAr,
        relationship: sg.guardian.relationship,
        phone: sg.guardian.phone,
        email: sg.guardian.email,
        occupation: sg.guardian.occupation,
        hasLogin: !!sg.guardian.userId,
        accessBlocked: sg.accessBlocked,
        blockedReason: canManageGuardians ? sg.blockedReason : null,
      })),
    })
  })
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const existing = await db.student.findUnique({ where: { id } })
    if (!existing) return fail("NOT_FOUND", "Student not found", 404)

    const data: Record<string, unknown> = {}
    if (body.fullName !== undefined) data.fullName = body.fullName
    if (body.fullNameAr !== undefined) data.fullNameAr = body.fullNameAr || null
    if (body.gender !== undefined) data.gender = body.gender
    if (body.dateOfBirth) data.dateOfBirth = new Date(body.dateOfBirth)
    if (body.nationality !== undefined) data.nationality = body.nationality || null
    if (body.address !== undefined) data.address = body.address || null
    // S3: bloodType and medicalNotes are NOT writable here — they live on the
    // health card route only, so saving the student's other data can never
    // empty them.
    if (body.status !== undefined) data.status = body.status

    if (body.classRoomId !== undefined && body.classRoomId !== existing.currentClassRoomId) {
      data.currentClassRoomId = body.classRoomId || null
      if (body.classRoomId) {
        const activeYear = await db.academicYear.findFirst({ where: { isActive: true } })
        if (activeYear) {
          await db.enrollment.upsert({
            where: { studentId_academicYearId: { studentId: id, academicYearId: activeYear.id } },
            create: { studentId: id, classRoomId: body.classRoomId, academicYearId: activeYear.id },
            update: { classRoomId: body.classRoomId, status: "ACTIVE" },
          })
        }
      }
    }

    const student = await db.student.update({ where: { id }, data })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Student",
      entityId: id,
      meta: { fields: Object.keys(data) },
      ip: getClientIp(req),
    })

    return ok({ id: student.id })
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:delete")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, include: { invoices: { where: { status: { notIn: ["PAID", "CANCELLED"] } } } } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    if (student.invoices.length > 0) {
      return fail("HAS_OUTSTANDING_FEES", "Student has unpaid invoices; settle finances before withdrawal", 409)
    }

    // Soft delete: keep academic & financial history, mark as withdrawn.
    await db.student.update({ where: { id }, data: { status: "WITHDRAWN", currentClassRoomId: null } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Student",
      entityId: id,
      meta: { studentNo: student.studentNo, mode: "soft" },
      ip: getClientIp(req),
    })

    return ok({ id, mode: "soft" })
  })
}
