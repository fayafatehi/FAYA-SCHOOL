// U1 point 8: lost phone and no recovery code. Somebody with users:update
// resets two-step sign-in on the users page, with a reason. The person gets
// a notification in the app, and it is logged without any code or key.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { accountAdminProblem } from "@/lib/role-rules"

const schema = z.object({ reason: z.string().trim().min(3).max(300) })

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "users:update")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const { reason } = schema.parse(await req.json())

    const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user) return fail("NOT_FOUND", "User not found", 404)
    const targetRoles = user.roles.map((r) => r.role.key)

    // U1 point 9: ONE rule for who may reset whose two-step sign-in. Nobody
    // resets their own here — the security page does that with password and
    // code.
    const problem = accountAdminProblem(g.session, targetRoles, id === g.session.sub)
    if (problem) return fail("FORBIDDEN", problem, 403)

    if (!user.mfaEnabled && !user.mfaPendingSecret && !user.mfaSecret) {
      return fail("MFA_NOT_ENABLED", "Two-step sign-in is not on for this account", 409)
    }

    await db.$transaction([
      db.user.update({
        where: { id: user.id },
        data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null, lastTotpStep: 0, sessionVersion: { increment: 1 } },
      }),
      db.recoveryCode.deleteMany({ where: { userId: user.id } }),
    ])

    await db.notification.create({
      data: {
        userId: user.id,
        title: "Two-step sign-in was reset",
        titleAr: "تمت إعادة تعيين التحقق بخطوتين",
        body: `Two-step sign-in was reset for your account (${reason}). Set it up again on the security page.`,
        bodyAr: `تمت إعادة تعيين التحقق بخطوتين لحسابك (${reason}). يُرجى إعداده مرة أخرى من صفحة الأمان.`,
        type: "INFO",
        link: "/portal/security",
      },
    })

    // Logged with the reason only — no code, no key, no secret.
    await logAudit({ userId: g.session.sub, action: "MFA_RESET", entity: "User", entityId: user.id, meta: { reason }, ip: getClientIp(req) })

    // The actor's own session is untouched; the target's sessions are all
    // over through the version bump. Nothing to re-issue here.
    return ok({ id: user.id, mfaEnabled: false })
  })
}
