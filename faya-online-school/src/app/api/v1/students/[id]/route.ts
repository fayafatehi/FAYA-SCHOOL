import { z } from "zod"

import { db } from "@/lib/prisma"
import { putChildInClass, type SeatCheckResult } from "@/lib/class-seats"
import { mayOverfill, overCapacityMeta, seatAnswer } from "@/lib/seat-answer"
import { nextReference } from "@/lib/seq"
import { nameColumnsOf } from "@/lib/name-search"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentFieldAccess } from "@/lib/student-fields"

// S3: bloodType and medicalNotes live ONLY on the health card route
// (students/[id]/health, health:read/manage, audit-logged). They never leave
// the server through this route — not even for privileged roles.
// S6.3: the answer is an ALLOWLIST per permission, built by ONE function
// (studentFieldAccess) that the admin student page shares, so the page and
// this route cannot drift apart.

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  // T2: somebody with classes:manage may fill the last seat over capacity,
  // after the screen asked.
  overCapacity: z.boolean().optional(),
  // T1: the Arabic name in parts — first and family required together with
  // the parts; fullNameAr is rebuilt from them.
  firstNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  fatherNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  grandfatherNameAr: z.string().trim().max(60).optional().or(z.literal("")),
  familyNameAr: z.string().trim().max(60).optional().or(z.literal("")),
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

    const fields = await studentFieldAccess(g.session, id)
    if (!fields.canRead) return fail("FORBIDDEN", "Not your child", 403)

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

    const mainGuardian = student.guardians.find((sg) => sg.isPrimary) ?? student.guardians[0]

    // The base identity every reader of the student gets (S6.3).
    const out: Record<string, unknown> = {
      id: student.id,
      schoolId: student.schoolId,
      userId: student.userId,
      studentNo: student.studentNo,
      fullName: student.fullName,
      fullNameAr: student.fullNameAr,
      firstNameAr: student.firstNameAr,
      fatherNameAr: student.fatherNameAr,
      grandfatherNameAr: student.grandfatherNameAr,
      familyNameAr: student.familyNameAr,
      photoUrl: student.photoUrl,
      status: student.status,
      enrolledAt: student.enrolledAt,
      currentClassRoomId: student.currentClassRoomId,
      currentClass: student.currentClass,
    }
    if (fields.birth) {
      out.dateOfBirth = student.dateOfBirth
      out.gender = student.gender
    }
    if (fields.details) {
      out.address = student.address
      out.nationality = student.nationality
      out.previousSchool = student.previousSchool
      out.previousGrade = student.previousGrade
      out.enrollments = student.enrollments
    }
    if (fields.notes) out.notes = student.notes
    if (fields.leaving) {
      out.leavingReason = student.leavingReason
      out.leavingNote = student.leavingNote
      out.leftAt = student.leftAt
    }
    if (fields.guardiansFull) {
      out.guardians = student.guardians.map((sg) => ({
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
        // S2: the reason rides only with guardians:manage.
        blockedReason: fields.blockedReason ? sg.blockedReason : null,
      }))
    } else if (fields.guardianContact && mainGuardian) {
      // S6.4: the billing contact is for staff whose STAFF role holds
      // finance:read, and for a parent on their own child.
      out.guardians = [
        {
          id: mainGuardian.id,
          guardianId: mainGuardian.guardianId,
          isPrimary: mainGuardian.isPrimary,
          fullName: mainGuardian.guardian.fullName,
          fullNameAr: mainGuardian.guardian.fullNameAr,
          relationship: mainGuardian.guardian.relationship,
          phone: mainGuardian.guardian.phone,
          email: null,
          occupation: null,
          hasLogin: !!mainGuardian.guardian.userId,
          accessBlocked: mainGuardian.accessBlocked,
          blockedReason: null,
        },
      ]
    }
    // A family never sees an invoice that still waits for approval (S5c).
    if (fields.invoices) out.invoices = student.invoices.filter((i) => fields.draftInvoices || i.status !== "DRAFT")

    return ok(out)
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
    // T1: when any name field is sent, ALL the name columns are rebuilt
    // through the one function — searchName can never fall behind.
    if (body.firstNameAr !== undefined || body.fatherNameAr !== undefined || body.grandfatherNameAr !== undefined || body.familyNameAr !== undefined || body.fullNameAr !== undefined || body.fullName !== undefined) {
      // A corrected full Arabic name without parts replaces the saved parts:
      // otherwise the old parts would win, and the correction would be lost.
      const partsSent = [body.firstNameAr, body.fatherNameAr, body.grandfatherNameAr, body.familyNameAr].some((p) => p !== undefined)
      const dropParts = !partsSent && body.fullNameAr !== undefined && (body.fullNameAr || null) !== existing.fullNameAr
      const saved = dropParts ? { firstNameAr: null, fatherNameAr: null, grandfatherNameAr: null, familyNameAr: null } : existing
      try {
        const names = nameColumnsOf({
          fullName: body.fullName ?? existing.fullName,
          fullNameAr: body.fullNameAr !== undefined ? body.fullNameAr || null : existing.fullNameAr,
          firstNameAr: body.firstNameAr !== undefined ? body.firstNameAr || null : saved.firstNameAr,
          fatherNameAr: body.fatherNameAr !== undefined ? body.fatherNameAr || null : saved.fatherNameAr,
          grandfatherNameAr: body.grandfatherNameAr !== undefined ? body.grandfatherNameAr || null : saved.grandfatherNameAr,
          familyNameAr: body.familyNameAr !== undefined ? body.familyNameAr || null : saved.familyNameAr,
        })
        data.fullName = names.fullName
        data.fullNameAr = names.fullNameAr
        data.firstNameAr = names.firstNameAr
        data.fatherNameAr = names.fatherNameAr
        data.grandfatherNameAr = names.grandfatherNameAr
        data.familyNameAr = names.familyNameAr
        data.searchName = names.searchName
      } catch (err) {
        return fail("VALIDATION_ERROR", err instanceof Error ? err.message : "Invalid name", 422)
      }
    }
    if (body.gender !== undefined) data.gender = body.gender
    if (body.dateOfBirth) data.dateOfBirth = new Date(body.dateOfBirth)
    if (body.nationality !== undefined) data.nationality = body.nationality || null
    if (body.address !== undefined) data.address = body.address || null
    // S3: bloodType and medicalNotes are NOT writable here — they live on the
    // health card route only, so saving the student's other data can never
    // empty them.
    if (body.status !== undefined) data.status = body.status

    // T2: the class placement goes through the ONE function — same rules as
    // every other writer — inside one Serializable transaction with the
    // student update, so the seat and the row move together.
    let student
    let seat: SeatCheckResult | null = null
    try {
      student = await nextReference(async () => {
        return db.$transaction(
          async (tx) => {
            if (body.classRoomId !== undefined && body.classRoomId !== existing.currentClassRoomId) {
              if (body.classRoomId) {
                const activeYear = await tx.academicYear.findFirst({ where: { isActive: true }, select: { id: true } })
                if (!activeYear) throw new Error("NO_ACTIVE_YEAR")
                seat = await putChildInClass(tx, { studentId: id, classRoomId: body.classRoomId, academicYearId: activeYear.id, overCapacity: mayOverfill(g.session.roles, body.overCapacity) })
              } else {
                await tx.student.update({ where: { id }, data: { currentClassRoomId: null } })
                await tx.enrollment.updateMany({ where: { studentId: id, status: "ACTIVE" }, data: { status: "WITHDRAWN" } })
              }
            }
            return tx.student.update({ where: { id }, data })
          },
          { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
        )
      })
    } catch (err) {
      const answer = seatAnswer(err, g.session.roles)
      if (answer) return answer
      throw err
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Student",
      entityId: id,
      meta: { ...overCapacityMeta(seat), fields: [...Object.keys(data), ...(body.classRoomId !== undefined ? ["classRoomId"] : [])] },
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
