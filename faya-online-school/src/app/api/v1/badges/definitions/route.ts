import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { BADGE_RULES } from "@/lib/badges"

const createSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/, "code must be UPPER_SNAKE_CASE"),
  name: z.string().trim().min(1).max(80),
  nameAr: z.string().trim().min(1).max(80),
  // The screen sends null for an empty description — accept null, not 422.
  description: z.string().trim().max(300).nullable().optional().or(z.literal("")),
  descriptionAr: z.string().trim().max(300).nullable().optional().or(z.literal("")),
  icon: z.string().trim().min(1).max(8).optional(),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  rule: z.enum(BADGE_RULES).optional().nullable(),
  threshold: z.number().int().positive().max(1_000_000).optional().nullable(),
})

/** GET /api/v1/badges/definitions — the badge catalog with the number of
 * holders. STAFF ONLY: families (students and parents) must not see the
 * definitions or how many students hold each badge; they see their own
 * student's badges through the family endpoints instead. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (g.session.roles.includes("STUDENT") || g.session.roles.includes("PARENT")) {
      return fail("FORBIDDEN", "Families cannot list badge definitions", 403)
    }

    const definitions = await db.badgeDefinition.findMany({
      orderBy: [{ rule: "asc" }, { code: "asc" }],
      select: {
        id: true, code: true, name: true, nameAr: true, description: true, descriptionAr: true,
        icon: true, color: true, rule: true, threshold: true, isActive: true,
        _count: { select: { studentBadges: true } },
      },
    })
    return ok({ items: definitions })
  })
}

/** POST /api/v1/badges/definitions — define a badge (academic:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "No school exists yet", 404)
    // A rule badge needs a threshold; a manual badge must not carry one.
    if ((body.rule && !body.threshold) || (!body.rule && body.threshold)) {
      return fail("VALIDATION_ERROR", "A rule badge needs a threshold and a manual badge must not have one", 422)
    }

    const definition = await db.badgeDefinition.create({
      data: {
        schoolId: school.id,
        code: body.code,
        name: body.name,
        nameAr: body.nameAr,
        description: body.description || null,
        descriptionAr: body.descriptionAr || null,
        icon: body.icon ?? "🏅",
        color: body.color ?? "#f59e0b",
        rule: body.rule ?? null,
        threshold: body.threshold ?? null,
      },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "BadgeDefinition", entityId: definition.id, meta: { code: body.code, rule: body.rule ?? null }, ip: getClientIp(req) })
    return ok(definition, 201)
  })
}
