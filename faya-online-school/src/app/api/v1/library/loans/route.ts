import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { loanStatus } from "@/lib/library"

const borrowSchema = z.object({
  bookId: z.string().min(1),
  studentId: z.string().min(1).optional(),
  employeeId: z.string().min(1).optional(),
  dueAt: z.coerce.date(),
})

/** GET /api/v1/library/loans?status=ACTIVE|RETURNED|OVERDUE — paginated loans (library:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "library:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url)
    const status = (url.searchParams.get("status") ?? "").toUpperCase()
    const now = new Date()

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    // DB filters mirror loanStatus() semantics: RETURNED wins, then compare
    // dueAt against now for open loans.
    const statusWhere: Prisma.BookLoanWhereInput =
      status === "RETURNED"
        ? { returnedAt: { not: null } }
        : status === "ACTIVE"
          ? { returnedAt: null, dueAt: { gte: now } }
          : status === "OVERDUE"
            ? { returnedAt: null, dueAt: { lt: now } }
            : {}

    const where: Prisma.BookLoanWhereInput = { book: { schoolId: school.id }, ...statusWhere }

    const [total, rows] = await Promise.all([
      db.bookLoan.count({ where }),
      db.bookLoan.findMany({
        where,
        orderBy: { borrowedAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: {
          book: { select: { title: true, titleAr: true } },
          student: { select: { fullName: true, fullNameAr: true, studentNo: true } },
        },
      }),
    ])

    // employeeId is a plain column (no relation); resolve staff names separately.
    const employeeIds = [...new Set(rows.map((r) => r.employeeId).filter((v): v is string => !!v))]
    const employees = employeeIds.length
      ? await db.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, fullName: true, fullNameAr: true } })
      : []
    const employeeById = new Map(employees.map((e) => [e.id, e]))

    return ok({
      meta: listMeta(total, p),
      items: rows.map((loan) => ({
        id: loan.id,
        book: loan.book,
        student: loan.student,
        employeeName: loan.employeeId ? employeeById.get(loan.employeeId)?.fullName ?? null : null,
        employeeNameAr: loan.employeeId ? employeeById.get(loan.employeeId)?.fullNameAr ?? null : null,
        borrowedAt: loan.borrowedAt,
        dueAt: loan.dueAt,
        returnedAt: loan.returnedAt,
        fine: loan.fine,
        status: loanStatus(loan),
      })),
    })
  })
}

/** POST /api/v1/library/loans — borrow a book (library:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "library:manage")
    if (isGuardFailure(g)) return g.response

    const body = borrowSchema.parse(await req.json())

    if (!body.studentId && !body.employeeId) {
      return fail("VALIDATION_ERROR", "A student or staff borrower is required", 422)
    }
    if (body.dueAt.getTime() <= Date.now()) {
      return fail("VALIDATION_ERROR", "Due date must be in the future", 422)
    }

    const book = await db.book.findUnique({ where: { id: body.bookId } })
    if (!book) return fail("NOT_FOUND", "Book not found", 404)
    if (book.copiesAvailable <= 0) {
      return fail("VALIDATION_ERROR", "No copies available", 422)
    }

    if (body.studentId) {
      const student = await db.student.findUnique({ where: { id: body.studentId } })
      if (!student) return fail("NOT_FOUND", "Student not found", 404)
    }
    if (body.employeeId) {
      const employee = await db.employee.findUnique({ where: { id: body.employeeId } })
      if (!employee) return fail("NOT_FOUND", "Employee not found", 404)
    }

    const loan = await db.$transaction(async (tx) => {
      const created = await tx.bookLoan.create({
        data: {
          bookId: body.bookId,
          studentId: body.studentId || null,
          employeeId: body.employeeId || null,
          dueAt: body.dueAt,
        },
      })
      await tx.book.update({ where: { id: body.bookId }, data: { copiesAvailable: { decrement: 1 } } })
      return created
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "BookLoan",
      entityId: loan.id,
      meta: { bookId: body.bookId, studentId: body.studentId ?? null, employeeId: body.employeeId ?? null, dueAt: body.dueAt.toISOString() },
      ip: getClientIp(req),
    })

    return ok({ id: loan.id }, 201)
  })
}
