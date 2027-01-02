// U1 point 5: switching off needs the own password and a code or a recovery
// code. When the school requires two-step sign-in for one of this person's
// roles, it cannot be switched off here at all.
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { verifyTotpStep } from "@/lib/auth/totp"
import { verifyPassword } from "@/lib/auth/password"
import { signSessionForUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/auth/session"
import { normalizeRecoveryCode } from "@/lib/auth/recovery"
import { mfaRequiredRoles } from "@/lib/auth/mfa-gate"

const schema = z.object({ password: z.string().min(1), code: z.string().trim().min(5).max(40) })

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const { password, code } = schema.parse(await req.json())
    const user = await db.user.findUnique({ where: { id: g.session.sub }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user || !user.isActive || !user.mfaEnabled || !user.mfaSecret) {
      return fail("MFA_NOT_ENABLED", "Two-step sign-in is not on for this account", 409)
    }

    const roles = user.roles.map((r) => r.role.key)
    // Required means it cannot be switched off — the ROLE list decides, not
    // whether this account already has two-step sign-in.
    const required = await mfaRequiredRoles(db)
    if (roles.some((r) => required.includes(r))) {
      return fail("MFA_REQUIRED", "The school requires two-step sign-in for your role — it cannot be switched off", 409)
    }

    if (!(await verifyPassword(password, user.passwordHash))) {
      return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    }

    // A code: the app's, or one of the one-time recovery codes.
    let codeOk = verifyTotpStep(user.mfaSecret, code) !== null
    if (!codeOk && /^\d{6}$/.test(code.trim())) codeOk = false
    if (!codeOk) {
      const candidates = await db.recoveryCode.findMany({ where: { userId: user.id, usedAt: null } })
      for (const rc of candidates) {
        if (await verifyPassword(normalizeRecoveryCode(code), rc.hash)) {
          const claimed = await db.recoveryCode.updateMany({ where: { id: rc.id, usedAt: null }, data: { usedAt: new Date() } })
          if (claimed.count === 1) {
            codeOk = true
            break
          }
        }
      }
    }
    if (!codeOk) return fail("MFA_INVALID", "Invalid authentication code", 401)

    await db.user.update({
      where: { id: user.id },
      data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null, lastTotpStep: 0, sessionVersion: { increment: 1 } },
    })
    await db.recoveryCode.deleteMany({ where: { userId: user.id } })

    await logAudit({ userId: user.id, action: "MFA_DISABLED", entity: "User", entityId: user.id, ip: getClientIp(req) })

    const sessionToken = await signSessionForUser(db, user.id)
    const res = NextResponse.json({ ok: true, data: { enabled: false } })
    if (sessionToken) res.cookies.set(SESSION_COOKIE, sessionToken, SESSION_COOKIE_OPTIONS)
    return res
  })
}
