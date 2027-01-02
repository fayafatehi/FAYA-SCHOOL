// U1 point 2: new recovery codes make the old ones useless, and need the
// password and a code. The new ten are shown once and stored only as hashes.
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { verifyTotpStep } from "@/lib/auth/totp"
import { verifyPassword, hashPassword } from "@/lib/auth/password"
import { signSessionForUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/auth/session"
import { generateRecoveryCodes, normalizeRecoveryCode } from "@/lib/auth/recovery"

const schema = z.object({ password: z.string().min(1), code: z.string().trim().regex(/^\d{6}$/) })

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const { password, code } = schema.parse(await req.json())
    const user = await db.user.findUnique({ where: { id: g.session.sub } })
    if (!user || !user.isActive || !user.mfaEnabled || !user.mfaSecret) {
      return fail("MFA_NOT_ENABLED", "Two-step sign-in is not on for this account", 409)
    }

    if (!(await verifyPassword(password, user.passwordHash))) {
      return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    }
    if (verifyTotpStep(user.mfaSecret, code) === null) {
      return fail("MFA_INVALID", "Invalid authentication code", 401)
    }

    await db.recoveryCode.deleteMany({ where: { userId: user.id } })
    const plain = generateRecoveryCodes()
    const hashes: { userId: string; hash: string }[] = []
    for (const c of plain) hashes.push({ userId: user.id, hash: await hashPassword(normalizeRecoveryCode(c)) })
    await db.recoveryCode.createMany({ data: hashes })

    await logAudit({ userId: user.id, action: "MFA_RECOVERY_REGENERATED", entity: "User", entityId: user.id, ip: getClientIp(req) })

    const sessionToken = await signSessionForUser(db, user.id)
    const res = NextResponse.json({ ok: true, data: { recoveryCodes: plain } })
    if (sessionToken) res.cookies.set(SESSION_COOKIE, sessionToken, SESSION_COOKIE_OPTIONS)
    return res
  })
}
