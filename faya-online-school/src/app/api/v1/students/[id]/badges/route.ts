import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { canReadStudent, studentAccess } from "@/lib/student-access"

const awardSchema = z.object({
  badgeId: z.string().min(1),
  note: z.string().trim().max(200).optional().or(z.literal("")),
})

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/v1/students/[id]/badges — a student's earned badges (students:read:
 * staff see everyone, students themselves, parents their children). */
export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    // studentAccess gives staff with students:read everyone, students
    // themselves and parents their children — everyone else nothing.
    if (!canReadStudent(await studentAccess(g.session, "students:read"), id)) return fail("FORBIDDEN", "Not your child", 403)

    const badges = await db.studentBadge.findMany({
      where: { studentId: id },
      orderBy: { awardedAt: "desc" },
      select: {
        id: true, awardedAt: true, note: true, awardedById: true,
        badge: { select: { id: true, code: true, name: true, nameAr: true, description: true, descriptionAr: true, icon: true, color: true, rule: true, threshold: true } },
        awardedBy: { select: { fullName: true, fullNameAr: true } },
      },
    })
    return ok({
      items: badges.map((b) => ({
        id: b.id,
        awardedAt: b.awardedAt,
        note: b.note,
        auto: b.awardedById === null,
        awardedByName: b.awardedBy?.fullName ?? null,
        awardedByNameAr: b.awardedBy?.fullNameAr ?? null,
        badge: b.badge,
      })),
    })
  })
}

/** POST /api/v1/students/[id]/badges — award a badge by hand (academic:manage). */
export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req, "academic:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = awardSchema.parse(await req.json())

    const student = await db.student.findUnique({ where: { id }, select: { id: true, fullName: true, fullNameAr: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const badge = await db.badgeDefinition.findUnique({ where: { id: body.badgeId }, select: { id: true, code: true, isActive: true } })
    if (!badge) return fail("NOT_FOUND", "Badge not found", 404)
    if (!badge.isActive) return fail("VALIDATION_ERROR", "This badge is deactivated", 422)

    const created = await db.studentBadge.create({
      data: { studentId: id, badgeId: badge.id, awardedById: g.session.sub, note: body.note || null },
      select: { id: true, awardedAt: true, badge: { select: { code: true, name: true, nameAr: true, icon: true } } },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "StudentBadge", entityId: created.id, meta: { studentId: id, badge: badge.code }, ip: getClientIp(req) })
    return ok(created, 201)
  })
}
