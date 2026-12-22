import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"

const generateSchema = z.object({
  academicYearId: z.string().min(1),
  gradeLevelId: z.string().min(1),
  dueDate: z.string().optional(),
})

/**
 * POST /api/v1/finance/fee-structures/generate — one invoice per ACTIVE
 * student in ACTIVE classrooms of the grade, built from the grade's active
 * fee structures. Invoice numbering reuses the existing convention
 * (`INV-<year>-<0001>` from count()+1) via nextReference, which retries the
 * whole transaction on unique violations with a fresh count.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = generateSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const academicYear = await db.academicYear.findUnique({ where: { id: body.academicYearId } })
    if (!academicYear) return fail("NOT_FOUND", "Academic year not found", 404)
    const gradeLevel = await db.gradeLevel.findUnique({ where: { id: body.gradeLevelId } })
    if (!gradeLevel) return fail("NOT_FOUND", "Grade level not found", 404)

    const structures = await db.feeStructure.findMany({
      where: { academicYearId: body.academicYearId, gradeLevelId: body.gradeLevelId, isActive: true },
      include: { feeType: { select: { id: true, name: true } } },
      orderBy: { id: "asc" },
    })
    if (structures.length === 0) {
      return fail("VALIDATION_ERROR", "No active fee structures for this grade and academic year", 422)
    }

    const enrollments = await db.enrollment.findMany({
      where: {
        academicYearId: body.academicYearId,
        status: "ACTIVE",
        classRoom: { gradeLevelId: body.gradeLevelId, isActive: true },
      },
      include: { student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } } },
      orderBy: { studentId: "asc" },
    })
    if (enrollments.length === 0) {
      return fail("VALIDATION_ERROR", "No active students enrolled in this grade", 422)
    }

    // Students already holding a non-cancelled invoice issued within this
    // academic year that contains one of the structure fee types are skipped.
    const studentIds = enrollments.map((e) => e.student.id)
    const existing = await db.invoice.findMany({
      where: {
        studentId: { in: studentIds },
        status: { not: "CANCELLED" },
        issueDate: { gte: academicYear.startDate, lte: academicYear.endDate },
      },
      select: { studentId: true, items: { select: { feeTypeId: true } } },
    })
    const covered = new Map<string, Set<string>>()
    for (const inv of existing) {
      const set = covered.get(inv.studentId) ?? new Set<string>()
      for (const item of inv.items) {
        if (item.feeTypeId) set.add(item.feeTypeId)
      }
      covered.set(inv.studentId, set)
    }

    const dueDate = body.dueDate ? new Date(body.dueDate) : null
    if (dueDate && isNaN(dueDate.getTime())) {
      return fail("VALIDATION_ERROR", "Invalid dueDate", 422)
    }
    const structureFeeTypeIds = structures.map((s) => s.feeTypeId)
    const targets = enrollments.filter((e) => {
      const set = covered.get(e.student.id)
      return !set || !structureFeeTypeIds.some((ft) => set.has(ft))
    })

    const { invoices, items } = await nextReference(async () => {
      let seq = await db.invoice.count()
      return db.$transaction(async (tx) => {
        let created = 0
        for (const enrollment of targets) {
          seq += 1
          const invoiceNo = `INV-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`
          const subtotal = structures.reduce((sum, s) => sum + s.amount, 0)
          await tx.invoice.create({
            data: {
              schoolId: school.id,
              studentId: enrollment.student.id,
              invoiceNo,
              issueDate: new Date(),
              dueDate,
              status: "ISSUED",
              subtotal,
              discount: 0,
              total: subtotal,
              paid: 0,
              createdById: g.session.sub,
              notes: `${academicYear.name} · ${gradeLevel.name}`,
              items: {
                create: structures.map((s) => ({
                  feeTypeId: s.feeTypeId,
                  description: s.feeType.name,
                  quantity: 1,
                  unitAmount: s.amount,
                  amount: s.amount,
                })),
              },
            },
          })
          created += 1
        }
        return { invoices: created, items: created * structures.length }
      })
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Invoice",
      entityId: null,
      meta: { invoices, items, academicYearId: body.academicYearId, gradeLevelId: body.gradeLevelId },
      ip: getClientIp(req),
    })

    return ok({ invoices, items }, 201)
  })
}
