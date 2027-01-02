// U1 point 3 + 4: the second sign-in step. The body stays { code }, the
// cookie stays faya_mfa and the error codes stay as they were — phone apps
// use them. A code now counts ONCE (the last used 30-second step is claimed
// with a guarded update, so the same code at the same moment in two requests
// gives one session). The 6-digit shape is the app's code; anything else of
// the recovery shape is one of the one-time codes. Wrong codes — of either
// kind — count for the ACCOUNT, as wrong passwords do: 5, then locked for 15
// minutes, no matter which address the request claims to come from. Both
// kinds of result leave a LoginAttempt row.
import { NextResponse } from "next/server"
import { z } from "zod"
import { cookies } from "next/headers"

import { db } from "@/lib/prisma"
import { verifyMfaToken, signSessionForUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS, MFA_COOKIE } from "@/lib/auth/session"
import { verifyTotpStep } from "@/lib/auth/totp"
import { verifyPassword } from "@/lib/auth/password"
import { normalizeRecoveryCode } from "@/lib/auth/recovery"
import { logAudit, getClientIp } from "@/lib/audit"
import { fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"

const MAX_FAILED = 5
const LOCK_MINUTES = 15

// The 6-digit app code, or a recovery code in the xxxxx-xxxxx-… shape. The
// body key stays `code` for the phone apps.
const schema = z.object({ code: z.string().trim().min(6).max(40) })

export async function POST(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    const limiter = rateLimit(`mfa:${ip}`, 10, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Try again later.", 429)
    }

    const jar = await cookies()
    const mfaToken = jar.get(MFA_COOKIE)?.value
    if (!mfaToken) return fail("MFA_EXPIRED", "MFA session expired, sign in again", 401)

    const userId = await verifyMfaToken(mfaToken)
    if (!userId) return fail("MFA_EXPIRED", "MFA session expired, sign in again", 401)

    const { code } = schema.parse(await req.json())

    const user = await db.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: { select: { key: true } } } } } })
    if (!user || !user.mfaEnabled || !user.mfaSecret || !user.isActive) {
      return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    }

    const baseMeta = { ip, userAgent: req.headers.get("user-agent") ?? undefined }

    // The account lock: wrong codes count like wrong passwords, against the
    // account — never against a claimed address.
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await db.loginAttempt.create({ data: { email: user.email, userId: user.id, success: false, stage: "MFA", ...baseMeta } })
      return fail("LOCKED", "Account temporarily locked", 423)
    }

    const countWrong = async () => {
      const failedAttempts = user.failedAttempts + 1
      const lockedUntil = failedAttempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null
      await db.user.update({ where: { id: user.id }, data: { failedAttempts, lockedUntil } })
      await db.loginAttempt.create({ data: { email: user.email, userId: user.id, success: false, stage: "MFA", ...baseMeta } })
      await logAudit({ userId: user.id, action: "MFA_FAILED", entity: "User", entityId: user.id, ip })
      // Locked answers like the password lock does: 423.
      return fail(lockedUntil ? "LOCKED" : "MFA_INVALID", lockedUntil ? "Account temporarily locked" : "Invalid authentication code", lockedUntil ? 423 : 401)
    }

    const trimmed = code.trim()

    // One: the app's 6-digit code — counts once, the step is claimed.
    if (/^\d{6}$/.test(trimmed)) {
      const step = verifyTotpStep(user.mfaSecret, trimmed)
      if (step === null) return countWrong()
      // The guarded claim: only a row that has not used THIS step signs in —
      // the same code at the same moment in two requests gives one session.
      const claimed = await db.user.updateMany({
        where: { id: user.id, mfaEnabled: true, lastTotpStep: { not: step } },
        data: { lastTotpStep: step, failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      })
      if (claimed.count !== 1) return countWrong()
    } else {
      // Two: one of the one-time recovery codes. Each is good for one
      // sign-in; the claim picks the row that is still unused.
      const candidates = await db.recoveryCode.findMany({ where: { userId: user.id, usedAt: null } })
      let claimedCodeId: string | null = null
      for (const rc of candidates) {
        if (!(await verifyPassword(normalizeRecoveryCode(trimmed), rc.hash))) continue
        const claim = await db.recoveryCode.updateMany({ where: { id: rc.id, usedAt: null }, data: { usedAt: new Date() } })
        if (claim.count === 1) {
          claimedCodeId = rc.id
          break
        }
      }
      if (!claimedCodeId) return countWrong()
      await db.user.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() } })
    }

    const roleKeys = user.roles.map((r) => r.role.key)
    await db.loginAttempt.create({ data: { email: user.email, userId: user.id, success: true, stage: "MFA", ...baseMeta } })
    await logAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, meta: { mfa: true }, ip })

    const session = await signSessionForUser(db, user.id)
    if (!session) return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)

    const res = NextResponse.json({ ok: true, data: { mfaRequired: false, roles: roleKeys } })
    res.cookies.set(SESSION_COOKIE, session, SESSION_COOKIE_OPTIONS)
    res.cookies.set(MFA_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 })
    return res
  })
}
