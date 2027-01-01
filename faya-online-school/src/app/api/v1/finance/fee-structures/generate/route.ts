import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { splitMissingFees } from "@/lib/finance-extras"
import { fullyCredited } from "@/lib/invoice-money"

const generateSchema = z.object({
  academicYearId: z.string().min(1),
  gradeLevelId: z.string().min(1),
  dueDate: z.string().optional(),
})

/** The academic year's LAST DAY runs to its end, not to midnight. The
 *  year endDate is stored as the date at 00:00, so an invoice issued any
 *  time on the final day was invisible to the already-billed read and two
 *  generations could double-bill (caught by the fee-generation race test
 *  when the calendar actually reached 2026-12-31). */
function endOfLastDay(d: Date): Date {
  return new Date(d.getTime() + 24 * 60 * 60_000 - 1)
}

/**
 * POST /api/v1/finance/fee-structures/generate — bills each ACTIVE student
 * in ACTIVE classrooms of the grade ONLY the structure fees they do not
 * already hold on a non-cancelled invoice within the academic year (fix
 * task 1: a student covered for tuition only still gets transport billed),
 * and reports everyone skipped with the reason. Invoice numbering reuses
 * the existing convention (`INV-<year>-<0001>` from count()+1) via
 * nextReference, which retries the whole transaction on unique violations
 * with a fresh count.
 *
 * M1: an invoice remembers its school year (academicYearId). A student is
 * already billed for a fee type when a non-cancelled invoice with that fee
 * type carries THIS year's id, or carries no year and was issued inside the
 * year, the last day included. An invoice of another year never counts — so
 * next year's fees can go out early without blocking this year's.
 *
 * Review finding R4: the already-billed invoices are read INSIDE the same
 * transaction as the writes, under Serializable isolation, so two concurrent
 * generations cannot both see an empty invoice list and bill everyone twice.
 * A serialization conflict (P2034) or a unique violation (P2002) retries the
 * whole read+write from scratch.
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

    const dueDate = body.dueDate ? new Date(body.dueDate) : null
    if (dueDate && isNaN(dueDate.getTime())) {
      return fail("VALIDATION_ERROR", "Invalid dueDate", 422)
    }

    const studentById = new Map(enrollments.map((e) => [e.student.id, e.student]))

    const run = async () =>
      db.$transaction(
        async (tx) => {
          // R4: students already holding a non-cancelled invoice that covers
          // one of the structure fee types for THIS year are billed for the
          // remaining fees only. M1: the year comes from the invoice's
          // academicYearId; an invoice without one counts for the year its
          // issueDate falls in, the last day included — never for another
          // year. This read happens in the SAME transaction as the writes
          // below, under Serializable isolation — a concurrent generation's
          // invoices are visible here (or the conflict aborts this
          // transaction and we retry).
          const existingRows = await tx.invoice.findMany({
            where: {
              studentId: { in: enrollments.map((e) => e.student.id) },
              status: { not: "CANCELLED" },
              OR: [
                { academicYearId: academicYear.id },
                { academicYearId: null, issueDate: { gte: academicYear.startDate, lte: endOfLastDay(academicYear.endDate) } },
              ],
            },
            select: { studentId: true, total: true, credited: true, items: { select: { feeTypeId: true } } },
          })
          // M3: an invoice whose whole total is credited no longer counts as
          // billed — even while money waits to be given back. A partly
          // credited one still counts, and so does one whose discount was the
          // whole amount (a full scholarship).
          const existing = existingRows.filter((inv) => !fullyCredited(inv))
          const covered = new Map<string, Set<string>>()
          for (const inv of existing) {
            const set = covered.get(inv.studentId) ?? new Set<string>()
            for (const item of inv.items) {
              if (item.feeTypeId) set.add(item.feeTypeId)
            }
            covered.set(inv.studentId, set)
          }

          const { targets, skippedStudentIds } = splitMissingFees(
            structures.map((s) => s.feeTypeId),
            enrollments.map((e) => ({ studentId: e.student.id })),
            covered,
          )
          const skipped: { studentId: string; studentNo: string | null; name: string; nameAr: string | null; reason: string }[] = skippedStudentIds.map((studentId) => {
            const s = studentById.get(studentId)!
            return { studentId, studentNo: s.studentNo, name: s.fullName, nameAr: s.fullNameAr, reason: "ALL_BILLED" }
          })

          let seq = await tx.invoice.count()
          let created = 0
          let createdItems = 0
          const billed: { studentId: string; studentNo: string | null; name: string; nameAr: string | null; feeTypes: string[] }[] = []
          for (const target of targets) {
            const student = studentById.get(target.studentId)!
            const missingStructures = structures.filter((s) => target.missingFeeTypeIds.includes(s.feeTypeId))
            const subtotal = missingStructures.reduce((sum, s) => sum + s.amount, 0)
            seq += 1
            const invoiceNo = `INV-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`
            await tx.invoice.create({
              data: {
                schoolId: school.id,
                studentId: student.id,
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
                // M1: the invoice remembers the year it bills, so the
                // already-billed read no longer depends on the issue date.
                academicYearId: academicYear.id,
                items: {
                  create: missingStructures.map((s) => ({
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
            createdItems += missingStructures.length
            billed.push({ studentId: student.id, studentNo: student.studentNo, name: student.fullName, nameAr: student.fullNameAr, feeTypes: missingStructures.map((s) => s.feeType.name) })
          }
          return { invoices: created, items: createdItems, billed, skipped }
        },
        {
          isolationLevel: "Serializable",
          maxWait: 10_000,
          timeout: 30_000,
        },
      )

    // The whole read+write reruns on a unique violation (invoice number
    // collision) or a serialization conflict (P2034) — both mean another
    // generation raced us and the database asked for a retry.
    const { invoices, items, billed, skipped } = await nextReference(run)

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Invoice",
      entityId: null,
      meta: { invoices, items, skipped: skipped.length, academicYearId: body.academicYearId, gradeLevelId: body.gradeLevelId },
      ip: getClientIp(req),
    })

    return ok({ invoices, items, billed, skipped }, 201)
  })
}
