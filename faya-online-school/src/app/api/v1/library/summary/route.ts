import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"

/** GET /api/v1/library/summary — catalog and loan counters (library:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "library:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const now = new Date()
    const [totalBooks, copiesAgg, availableAgg, activeLoans, overdueLoans, finesAgg] = await Promise.all([
      db.book.count({ where: { schoolId: school.id } }),
      db.book.aggregate({ where: { schoolId: school.id }, _sum: { copiesTotal: true } }),
      db.book.aggregate({ where: { schoolId: school.id }, _sum: { copiesAvailable: true } }),
      db.bookLoan.count({ where: { returnedAt: null, dueAt: { gte: now }, book: { schoolId: school.id } } }),
      db.bookLoan.count({ where: { returnedAt: null, dueAt: { lt: now }, book: { schoolId: school.id } } }),
      db.bookLoan.aggregate({ where: { returnedAt: { not: null }, book: { schoolId: school.id } }, _sum: { fine: true } }),
    ])

    return ok({
      totalBooks,
      totalCopies: copiesAgg._sum.copiesTotal ?? 0,
      availableCopies: availableAgg._sum.copiesAvailable ?? 0,
      activeLoans,
      overdueLoans,
      totalFines: finesAgg._sum.fine ?? 0,
    })
  })
}
