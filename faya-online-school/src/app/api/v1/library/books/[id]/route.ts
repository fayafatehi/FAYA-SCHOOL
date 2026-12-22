import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  titleAr: z.string().trim().max(150).nullable().optional(),
  isbn: z.string().trim().max(50).nullable().optional(),
  author: z.string().trim().max(150).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  copiesTotal: z.number().int().min(1).optional(),
})

/** PATCH /api/v1/library/books/[id] — partial update (library:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "library:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const book = await db.book.findUnique({ where: { id } })
    if (!book) return fail("NOT_FOUND", "Book not found", 404)

    const body = patchSchema.parse(await req.json())

    // Keep copiesAvailable consistent when the total changes; clamp 0..newTotal.
    let newTotal: number | undefined
    let newAvailable: number | undefined
    if (body.copiesTotal !== undefined && body.copiesTotal !== book.copiesTotal) {
      newTotal = body.copiesTotal
      newAvailable = Math.min(Math.max(book.copiesAvailable + (newTotal - book.copiesTotal), 0), newTotal)
    }

    const updated = await db.book.update({
      where: { id },
      data: {
        title: body.title ?? undefined,
        titleAr: body.titleAr !== undefined ? body.titleAr || null : undefined,
        isbn: body.isbn !== undefined ? body.isbn || null : undefined,
        author: body.author !== undefined ? body.author || null : undefined,
        category: body.category !== undefined ? body.category || null : undefined,
        copiesTotal: newTotal,
        copiesAvailable: newAvailable,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Book",
      entityId: id,
      meta: { fields: Object.keys(body), title: updated.title },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/library/books/[id] — refused while any loan history exists. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "library:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const book = await db.book.findUnique({ where: { id } })
    if (!book) return fail("NOT_FOUND", "Book not found", 404)

    const loanCount = await db.bookLoan.count({ where: { bookId: id } })
    if (loanCount > 0) {
      return fail("IN_USE", "Book has loans recorded and cannot be deleted", 409)
    }

    await db.book.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Book",
      entityId: id,
      meta: { title: book.title },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
