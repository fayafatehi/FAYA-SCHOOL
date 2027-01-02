import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { verifyPassword } from "@/lib/auth/password"
import { signSessionForUser, signMfaToken, SESSION_COOKIE, SESSION_COOKIE_OPTIONS, MFA_COOKIE } from "@/lib/auth/session"
import { logAudit, getClientIp } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"
import { fail, ok, handle } from "@/lib/api"

const MAX_FAILED = 5
const LOCK_MINUTES = 15

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
})

export async function POST(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    // E2E runs ~30 UI sign-ins serially and trips the 10/min limiter; the
    // flag is set only by faya-verify.sh / playwright invocations, never in
    // production deployments.
    const limiter = process.env.E2E_NO_WEBSERVER === "1" ? { allowed: true } : rateLimit(`login:${ip}`, 10, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Try again later.", 429)
    }

    const body = loginSchema.parse(await req.json())

    const user = await db.user.findUnique({
      where: { email: body.email },
      include: { roles: { include: { role: true } } },
    })

    const baseMeta = { ip, userAgent: req.headers.get("user-agent") ?? undefined }

    if (!user) {
      await db.loginAttempt.create({ data: { email: body.email, success: false, ...baseMeta } })
      return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await db.loginAttempt.create({ data: { email: body.email, userId: user.id, success: false, ...baseMeta } })
      return fail("LOCKED", "Account temporarily locked", 423)
    }

    const valid = await verifyPassword(body.password, user.passwordHash)
    if (!valid) {
      const failedAttempts = user.failedAttempts + 1
      const lockedUntil = failedAttempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null
      await db.user.update({ where: { id: user.id }, data: { failedAttempts, lockedUntil } })
      await db.loginAttempt.create({ data: { email: body.email, userId: user.id, success: false, ...baseMeta } })
      await logAudit({ userId: user.id, action: "LOGIN_FAILED", entity: "User", entityId: user.id, ip: baseMeta.ip })
      return fail(lockedUntil ? "LOCKED" : "INVALID_CREDENTIALS", lockedUntil ? "Account temporarily locked" : "Invalid email or password", 401)
    }

    if (!user.isActive) {
      await db.loginAttempt.create({ data: { email: body.email, userId: user.id, success: false, ...baseMeta } })
      return fail("DISABLED", "This account is disabled", 403)
    }

    // MFA step when enabled
    if (user.mfaEnabled && user.mfaSecret) {
      const mfaToken = await signMfaToken(user.id)
      const res = NextResponse.json({ ok: true, data: { mfaRequired: true, mfaToken } })
      res.cookies.set(MFA_COOKIE, mfaToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 300,
      })
      return res
    }

    // Success: reset counters, update login info, issue session.
    // U1: the reset happens HERE — a completed sign-in — never at the
    // password step of a two-step account, so wrong codes stay counted.
    const roleKeys = user.roles.map((r) => r.role.key)
    await db.user.update({
      where: { id: user.id },
      data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    })
    await db.loginAttempt.create({ data: { email: body.email, userId: user.id, success: true, ...baseMeta } })
    await logAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, ip: baseMeta.ip })

    // U1: one function builds the session from the database — the token
    // carries the account's session version.
    const session = await signSessionForUser(db, user.id)
    if (!session) return fail("DISABLED", "This account is disabled", 403)

    const res = NextResponse.json({ ok: true, data: { mfaRequired: false, roles: roleKeys } })
    res.cookies.set(SESSION_COOKIE, session, SESSION_COOKIE_OPTIONS)
    return res
  })
}
