import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { portfolioRights } from "@/lib/portfolio-access"

const commentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
})

type Ctx = { params: Promise<{ id: string; itemId: string }> }

/** GET /api/v1/students/[id]/portfolio/[itemId]/comments — everyone who may
 * read the portfolio may read its comments. */
export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canRead) return fail("FORBIDDEN", "Not your portfolio", 403)

    const item = await db.portfolioItem.findFirst({ where: { id: itemId, studentId: id }, select: { id: true } })
    if (!item) return fail("NOT_FOUND", "Portfolio item not found", 404)

    const comments = await db.portfolioComment.findMany({
      where: { itemId },
      orderBy: { createdAt: "asc" },
      select: { id: true, body: true, createdAt: true, author: { select: { fullName: true, fullNameAr: true } } },
    })
    return ok({
      items: comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        authorName: c.author.fullName,
        authorNameAr: c.author.fullNameAr,
      })),
    })
  })
}

/** POST /api/v1/students/[id]/portfolio/[itemId]/comments — teachers of the
 * student's current class and portal admins comment; students and guardians
 * read but do not comment. */
export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params
    const body = commentSchema.parse(await req.json())

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canComment) return fail("FORBIDDEN", "You cannot comment on this portfolio", 403)

    const item = await db.portfolioItem.findFirst({ where: { id: itemId, studentId: id }, select: { id: true } })
    if (!item) return fail("NOT_FOUND", "Portfolio item not found", 404)

    const created = await db.portfolioComment.create({
      data: { itemId, authorId: g.session.sub, body: body.body },
      select: { id: true, body: true, createdAt: true },
    })
    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "PortfolioComment", entityId: created.id, meta: { studentId: id, itemId }, ip: getClientIp(req) })
    return ok(created, 201)
  })
}
