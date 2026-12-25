import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherClassRoomIds } from "@/lib/portal"
import { portfolioRights } from "@/lib/portfolio-access"

// C4: a badge given by hand NEEDS a reason.
const awardSchema = z.object({
  badgeId: z.string().min(1),
  note: z.string().trim().min(1, "A reason is required for a badge given by hand").max(200),
})

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/v1/students/[id]/badges — a student's earned badges. D3: reading
 * badges follows the SAME rule as reading the portfolio
 * (src/lib/portfolio-access.ts): the student themselves, approved guardians,
 * teachers of the student's CURRENT class and portal admins. Staff who merely
 * hold students:read — an accountant, a librarian, an admissions officer, a
 * teacher of another class — are refused, exactly like the portfolio. */
export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canRead) return fail("FORBIDDEN", "Not your portfolio", 403)

    const badges = await db.studentBadge.findMany({
      where: { studentId: id, revokedAt: null },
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

/** POST /api/v1/students/[id]/badges — award a badge by hand. Who may give:
 * hasPortalAdminRole, and a teacher whose classes include the student's
 * CURRENT class. A reason is required. Reviving a taken-back badge clears the
 * revocation (who/when are kept in audit). */
export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = awardSchema.parse(await req.json())

    const student = await db.student.findUnique({
      where: { id },
      select: { id: true, fullName: true, fullNameAr: true, currentClassRoomId: true },
    })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    // Who may give and take back: portal admins, and teachers of the
    // student's current class. Everyone else — even with students:read — 403.
    let mayAward = hasPortalAdminRole(g.session.roles)
    if (!mayAward && g.session.roles.includes("TEACHER")) {
      const employee = await db.employee.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      if (employee && student.currentClassRoomId) {
        const mine = await getTeacherClassRoomIds(employee.id)
        mayAward = mine.includes(student.currentClassRoomId)
      }
    }
    if (!mayAward) return fail("FORBIDDEN", "You can only award badges to students of your own classes", 403)

    const badge = await db.badgeDefinition.findUnique({ where: { id: body.badgeId }, select: { id: true, code: true, isActive: true } })
    if (!badge) return fail("NOT_FOUND", "Badge not found", 404)
    if (!badge.isActive) return fail("VALIDATION_ERROR", "This badge is deactivated", 422)

    const select = { id: true, awardedAt: true, note: true, badge: { select: { code: true, name: true, nameAr: true, icon: true } } }
    const existing = await db.studentBadge.findUnique({ where: { studentId_badgeId: { studentId: id, badgeId: badge.id } } })
    if (existing) {
      if (!existing.revokedAt) return fail("CONFLICT", "The student already holds this badge", 409)
      // A badge that was taken back CAN be given again by hand — the row is
      // revived with the new reason; who revoked it stays in the audit log.
      const revived = await db.studentBadge.update({
        where: { id: existing.id },
        data: { awardedAt: new Date(), awardedById: g.session.sub, note: body.note, revokedAt: null, revokedById: null },
        select,
      })
      await logAudit({ userId: g.session.sub, action: "CREATE", entity: "StudentBadge", entityId: existing.id, meta: { studentId: id, badge: badge.code, revived: true, reason: body.note }, ip: getClientIp(req) })
      return ok(revived, 200)
    }

    const created = await db.studentBadge.create({
      data: { studentId: id, badgeId: badge.id, awardedById: g.session.sub, note: body.note },
      select,
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "StudentBadge", entityId: created.id, meta: { studentId: id, badge: badge.code, reason: body.note }, ip: getClientIp(req) })
    return ok(created, 201)
  })
}
