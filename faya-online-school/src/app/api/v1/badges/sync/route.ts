import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { syncSchoolBadges } from "@/lib/badges"

/** POST /api/v1/badges/sync — auto-award every active rule badge (academic:manage).
 * Deterministic and idempotent: a student who already holds a badge is never
 * awarded it twice; a student whose numbers dropped keeps the badge (badges
 * are earned, not confiscated). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "No school exists yet", 404)

    const result = await syncSchoolBadges(school.id)
    await logAudit({ userId: g.session.sub, action: "SYNC", entity: "StudentBadge", entityId: school.id, meta: { ...result }, ip: getClientIp(req) })
    return ok(result)
  })
}
