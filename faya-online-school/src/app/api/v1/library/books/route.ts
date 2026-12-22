import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  title: z.string().trim().min(1).max(150),
  titleAr: z.string().trim().max(150).optional(),
  isbn: z.string().trim().max(50).optional(),
  author: z.string().trim().max(150).optional(),
  category: z.string().trim().max(100).optional(),
  copiesTotal: z.number().int().min(1).default(1),
})

/** GET /api/v1/library/books?search&category — paginated catalog (library:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "library:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const p = parseListParams(url)
    const category = url.searchParams.get("category") ?? ""

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const where: Prisma.BookWhereInput = {
      schoolId: school.id,
      category: category || undefined,
      OR: p.search
        ? [{ title: { contains: p.search } }, { titleAr: { contains: p.search } }, { isbn: { contains: p.search } }]
        : undefined,
    }

    const [total, rows] = await Promise.all([
      db.book.count({ where }),
      db.book.findMany({
        where,
        orderBy: { title: "asc" },
        skip: p.skip,
        take: p.take,
        include: { _count: { select: { loans: true } } },
      }),
    ])

    return ok({
      meta: listMeta(total, p),
      items: rows.map((b) => ({
        id: b.id,
        isbn: b.isbn,
        title: b.title,
        titleAr: b.titleAr,
        author: b.author,
        category: b.category,
        copiesTotal: b.copiesTotal,
        copiesAvailable: b.copiesAvailable,
        loanCount: b._count.loans,
      })),
    })
  })
}

/** POST /api/v1/library/books — create a catalog entry (library:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "library:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const book = await db.book.create({
      data: {
        schoolId: school.id,
        title: body.title,
        titleAr: body.titleAr || null,
        isbn: body.isbn || null,
        author: body.author || null,
        category: body.category || null,
        copiesTotal: body.copiesTotal,
        copiesAvailable: body.copiesTotal,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Book",
      entityId: book.id,
      meta: { title: book.title, copiesTotal: book.copiesTotal },
      ip: getClientIp(req),
    })

    return ok({ id: book.id }, 201)
  })
}
