import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { searchNameOnly } from "@/lib/name-search"
import { logAudit, getClientIp } from "@/lib/audit"
import { hashPassword, newPasswordSchema } from "@/lib/auth/password"
import { ROLE_PERMISSIONS } from "@/lib/rbac"
import { accountEditProblem, roleChangeProblem, accountAdminProblem } from "@/lib/role-rules"

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  fullNameAr: z.string().trim().max(120).optional().or(z.literal("")),
  locale: z.enum(["en", "ar"]).optional(),
  isActive: z.boolean().optional(),
  // U1: a password staff set follows the same rule as one a person chooses.
  password: newPasswordSchema.optional().or(z.literal("")),
  roleKeys: z.array(z.string()).optional(),
})

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "users:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user) return fail("NOT_FOUND", "User not found", 404)

    const currentRoles = user.roles.map((r) => r.role.key)
    const accountProblem = accountEditProblem(g.session, currentRoles)
    if (accountProblem) return fail("FORBIDDEN", accountProblem, 403)

    // U1: setting another person's password and switching their account
    // follow ONE rule — see accountAdminProblem. Nobody sets their own
    // password here (the security page does that), and the protected admin
    // roles answer only to a SUPER_ADMIN or a SCHOOL_ADMIN.
    if (body.password) {
      const problem = accountAdminProblem(g.session, currentRoles, id === g.session.sub)
      if (problem) return fail("FORBIDDEN", problem, 403)
    }
    if (body.isActive !== undefined) {
      const problem = accountAdminProblem(g.session, currentRoles, false)
      if (problem) return fail("FORBIDDEN", problem, 403)
    }

    // Super admin cannot deactivate themselves (avoid lockout)
    if (body.isActive === false && user.roles.some((r) => r.role.key === "SUPER_ADMIN") && g.session.roles.includes("SUPER_ADMIN") && id === g.session.sub) {
      return fail("SELF_LOCKOUT", "You cannot deactivate your own account", 409)
    }

    const data: Record<string, unknown> = {}
    if (body.fullName || body.fullNameAr !== undefined) {
      Object.assign(data, searchNameOnly({ fullName: body.fullName || user.fullName, fullNameAr: body.fullNameAr ?? user.fullNameAr }))
    }
    if (body.locale) data.locale = body.locale
    if (body.isActive !== undefined) data.isActive = body.isActive
    // U1: a password staff set ends the person's sessions and the person
    // gets a notification that says so and tells them to choose their own.
    if (body.password) {
      data.passwordHash = await hashPassword(body.password)
      data.sessionVersion = { increment: 1 }
    }

    let roleIds: string[] | null = null
    if (body.roleKeys) {
      // U5 point 8: a role not in the code or the database answers 422 with
      // its name — nothing is saved.
      const unknownRoles = body.roleKeys.filter((k) => !ROLE_PERMISSIONS[k])
      if (unknownRoles.length > 0) return fail("VALIDATION_ERROR", `Unknown role: ${unknownRoles.join(", ")}`, 422, { roles: unknownRoles })
      const validRoles = body.roleKeys.filter((k) => k in ROLE_PERMISSIONS)
      if (validRoles.length === 0) return fail("VALIDATION_ERROR", "At least one valid role is required", 422)
      const roleProblem = roleChangeProblem(g.session, id, currentRoles, validRoles)
      if (roleProblem) return fail("FORBIDDEN", roleProblem, 403)
      roleIds = (await db.role.findMany({ where: { key: { in: validRoles } }, select: { id: true } })).map((r) => r.id)
    }

    await db.$transaction([
      ...(roleIds
        ? [
            db.userRole.deleteMany({ where: { userId: id } }),
            db.userRole.createMany({ data: roleIds.map((roleId) => ({ userId: id, roleId })) }),
          ]
        : []),
      db.user.update({ where: { id }, data }),
    ])

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "User",
      entityId: id,
      meta: { fields: Object.keys(data), roles: body.roleKeys ?? undefined, passwordReset: !!body.password },
      ip: getClientIp(req),
    })

    // U1: the person learns that staff set a password — and that they should
    // choose their own. The password itself never goes into the message.
    if (body.password) {
      await db.notification.create({
        data: {
          userId: id,
          title: "Your password was set by staff",
          titleAr: "تم تعيين كلمة المرور الخاصة بك من الإدارة",
          body: "A staff member set a new password for your account. Please sign in and choose your own on the security page.",
          bodyAr: "قام أحد أعضاء الإدارة بتعيين كلمة مرور جديدة لحسابك. يُرجى تسجيل الدخول واختيار كلمة مرورك الخاصة من صفحة الأمان.",
          type: "INFO",
          link: "/portal/security",
        },
      })
    }

    return ok({ id })
  })
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "users:delete")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    if (id === g.session.sub) return fail("SELF_LOCKOUT", "You cannot delete your own account", 409)

    const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user) return fail("NOT_FOUND", "User not found", 404)
    const problem = accountEditProblem(g.session, user.roles.map((r) => r.role.key))
    if (problem) return fail("FORBIDDEN", problem, 403)

    // Accounts are deactivated rather than hard-deleted to preserve audit trails.
    await db.user.update({ where: { id }, data: { isActive: false } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "User",
      entityId: id,
      meta: { email: user.email, mode: "deactivate" },
      ip: getClientIp(req),
    })

    return ok({ id, mode: "deactivate" })
  })
}
