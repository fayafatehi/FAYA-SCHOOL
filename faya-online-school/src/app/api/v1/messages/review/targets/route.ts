// K3: the person picker for the review screen — name search over accounts,
// returning id, name and role keys only (no emails, no phones). Reviewers
// hold users:read? Not necessarily (a principal does not) — this endpoint is
// the review screen's own, gated by the same role keys.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { canReviewMessages } from "@/lib/message-review"

/** GET /api/v1/messages/review/targets?search=… */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!canReviewMessages(g.session.roles)) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const url = new URL(req.url)
    const search = (url.searchParams.get("search") ?? "").trim()
    if (search.length < 2) return ok({ targets: [] })

    const users = await db.user.findMany({
      where: { isActive: true, fullName: { contains: search } },
      orderBy: { fullName: "asc" },
      take: 20,
      select: { id: true, fullName: true, roles: { select: { role: { select: { key: true } } } } },
    })

    return ok({
      targets: users.map((u) => ({
        id: u.id,
        name: u.fullName,
        roles: u.roles.map((r) => r.role.key).join(", "),
      })),
    })
  })
}
