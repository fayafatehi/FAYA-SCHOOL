// K3: the person picker for the review screen — name search over accounts,
// returning id, name and role keys only (no emails, no phones). Reviewers
// hold users:read? Not necessarily (a principal does not) — this endpoint is
// the review screen's own, gated by the same role keys.
import { db } from "@/lib/prisma"
import { searchWords } from "@/lib/name-search"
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

    // L2.2: open AND closed accounts (closed ones are marked, so the
    // messages of somebody who left can still be reviewed). The search
    // ignores case and finds Arabic names — Prisma's mode "insensitive"
    // does not exist on SQLite, so the matching happens in code.
    const lower = search.toLowerCase()
    const users = await db.user.findMany({
      where: {
        OR: [
          { fullName: { not: "" } },
          { fullNameAr: { not: null } },
        ],
      },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, fullNameAr: true, searchName: true, isActive: true, roles: { select: { role: { select: { key: true } } } } },
    })
    // T1: the folded words first (Arabic spelling variants, any order); the
    // plain lower-case compare stays for accounts whose searchName was never
    // filled (before the backfill script ran).
    const words = searchWords(search)
    const matched = users
      .filter((u) => {
        if (words.length > 0 && u.searchName) {
          return words.every((w) => u.searchName.includes(w))
        }
        return u.fullName.toLowerCase().includes(lower) || (u.fullNameAr ?? "").toLowerCase().includes(lower)
      })
      .slice(0, 20)

    return ok({
      targets: matched.map((u) => ({
        id: u.id,
        name: u.fullNameAr || u.fullName,
        roles: u.roles.map((r) => r.role.key).join(", "),
        closed: !u.isActive,
      })),
    })
  })
}
