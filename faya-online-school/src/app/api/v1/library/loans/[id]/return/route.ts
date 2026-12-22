import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { computeFine } from "@/lib/library"

const returnSchema = z.object({
  finePerDay: z.number().min(0).max(100).default(1),
})

/** POST /api/v1/library/loans/[id]/return — mark returned and compute fine (library:manage). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "library:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const body = returnSchema.parse(await req.json().catch(() => ({})))

    const loan = await db.bookLoan.findUnique({ where: { id }, include: { book: true } })
    if (!loan) return fail("NOT_FOUND", "Loan not found", 404)
    if (loan.returnedAt) return fail("DUPLICATE", "Loan has already been returned", 409)

    const now = new Date()
    const fine = computeFine(loan.dueAt, now, body.finePerDay)

    // Restock one copy, never above the total (guards against drifted counts).
    const newAvailable = Math.min(loan.book.copiesAvailable + 1, loan.book.copiesTotal)

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.bookLoan.update({ where: { id }, data: { returnedAt: now, fine } })
      await tx.book.update({ where: { id: loan.bookId }, data: { copiesAvailable: newAvailable } })
      return row
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "BookLoan",
      entityId: id,
      meta: { fine },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, fine })
  })
}
