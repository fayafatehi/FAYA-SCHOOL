import { NextResponse } from "next/server"
import { z } from "zod"
import { cookies } from "next/headers"

import { db } from "@/lib/prisma"
import { verifyMfaToken, signSession, SESSION_COOKIE, MFA_COOKIE } from "@/lib/auth/session"
import { verifyTotp } from "@/lib/auth/totp"
import { logAudit, getClientIp } from "@/lib/audit"
import { fail, handle } from "@/lib/api"
import { rateLimit } from "@/lib/rate-limit"
import { ROLE_PERMISSIONS } from "@/lib/rbac"

const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/) })

function resolvePerms(roleKeys: string[]): string[] {
  const perms = new Set<string>()
  for (const key of roleKeys) {
    const def = ROLE_PERMISSIONS[key]
    if (def === "*") return ["*"]
    for (const p of def ?? []) perms.add(p)
  }
  return Array.from(perms)
}

export async function POST(req: Request) {
  return handle(async () => {
    // Phase 9 remediation: throttle TOTP attempts (static scan P9-03 warning).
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

    const user = await db.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } })
    if (!user || !user.mfaEnabled || !user.mfaSecret || !user.isActive) {
      return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    }

    if (!verifyTotp(user.mfaSecret, code)) {
      await logAudit({ userId: user.id, action: "MFA_FAILED", entity: "User", entityId: user.id, ip: getClientIp(req) })
      return fail("MFA_INVALID", "Invalid authentication code", 401)
    }

    const roleKeys = user.roles.map((r) => r.role.key)
    await db.user.update({
      where: { id: user.id },
      data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    })
    await logAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, meta: { mfa: true } })

    const session = await signSession({
      sub: user.id,
      email: user.email,
      name: user.fullName,
      nameAr: user.fullNameAr ?? undefined,
      locale: user.locale,
      roles: roleKeys,
      perms: resolvePerms(roleKeys),
    })

    const res = NextResponse.json({ ok: true, data: { mfaRequired: false, roles: roleKeys } })
    res.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 8 * 60 * 60,
    })
    res.cookies.set(MFA_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 })
    return res
  })
}
