// U1 point 1 + 2: only the right code switches two-step sign-in on. The key
// moves from mfaPendingSecret to mfaSecret, ten recovery codes are made and
// returned ONCE, the session version goes up and the own browser gets a new
// session at once.
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { verifyTotpStep } from "@/lib/auth/totp"
import { signSessionForUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/auth/session"
import { generateRecoveryCodes, normalizeRecoveryCode } from "@/lib/auth/recovery"
import { hashPassword } from "@/lib/auth/password"

const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/) })

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const { code } = schema.parse(await req.json())
    const user = await db.user.findUnique({ where: { id: g.session.sub } })
    if (!user || !user.isActive) return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)
    if (user.mfaEnabled) return fail("ALREADY_ENABLED", "Two-step sign-in is already on", 409)
    if (!user.mfaPendingSecret) return fail("MFA_NOT_STARTED", "Open the set-up first — scan the code or keep the key", 409)

    const step = verifyTotpStep(user.mfaPendingSecret, code)
    if (step === null) return fail("MFA_INVALID", "Invalid authentication code", 401)

    // The claim: only a row still waiting for THIS pending key is switched
    // on — the same code twice, or two presses at once, switches on once.
    // The step is NOT recorded: the confirming code must not burn its own
    // 30-second window, or the very next sign-in code would be refused.
    const claimed = await db.user.updateMany({
      where: { id: user.id, mfaEnabled: false, mfaPendingSecret: user.mfaPendingSecret },
      data: { mfaSecret: user.mfaPendingSecret, mfaPendingSecret: null, mfaEnabled: true, sessionVersion: { increment: 1 } },
    })
    if (claimed.count !== 1) return fail("MFA_INVALID", "Invalid authentication code", 401)

    const plain = generateRecoveryCodes()
    const hashes: { userId: string; hash: string }[] = []
    for (const c of plain) hashes.push({ userId: user.id, hash: await hashPassword(normalizeRecoveryCode(c)) })
    await db.recoveryCode.createMany({ data: hashes })

    await logAudit({ userId: user.id, action: "MFA_ENABLED", entity: "User", entityId: user.id, ip: getClientIp(req) })

    // The version went up: the own browser gets a new session at once.
    const sessionToken = await signSessionForUser(db, user.id)
    const res = NextResponse.json({ ok: true, data: { enabled: true, recoveryCodes: plain } })
    if (sessionToken) res.cookies.set(SESSION_COOKIE, sessionToken, SESSION_COOKIE_OPTIONS)
    return res
  })
}
