// FUT-03 batch 1: passkey login — verify + issue session.
//
// POST /api/v1/auth/passkey/login
//   Public. Body: AuthenticationResponseJSON from the browser. Verifies the
//   assertion against the stored credential, then issues the SAME session as
//   the password login (signSession + SESSION_COOKIE, LoginAttempt + audit).
//   A passkey is treated as full authentication — MFA is not re-prompted
//   (possession + biometric/PIN already satisfies the second factor).
import { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { ok, fail, handle } from "@/lib/api"
import { deriveRp, verifyChallengeToken, fromBase64, WEBAUTHN_COOKIE } from "@/lib/webauthn"
import { verifyAuthenticationResponse } from "@simplewebauthn/server"
import { signSession, SESSION_COOKIE } from "@/lib/auth/session"
import { logAudit, getClientIp } from "@/lib/audit"
import { rateLimit } from "@/lib/rate-limit"
import { resolveRolePerms } from "@/lib/rbac"
import { z } from "zod"

const loginSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("public-key"),
    response: z
      .object({
        clientDataJSON: z.string().min(1),
        authenticatorData: z.string().min(1),
        signature: z.string().min(1),
      })
      .passthrough(),
  })
  .passthrough()

/** POST /api/v1/auth/passkey/login */
export async function POST(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    // Same e2e-mode exemption as the password login route (see comment there).
    const limiter = process.env.E2E_NO_WEBSERVER === "1" ? { allowed: true } : rateLimit(`passkey-login:${ip}`, 10, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Try again later.", 429)
    }

    const parsed = loginSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }

    const cookie = req.headers.get("cookie") ?? ""
    const token = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${WEBAUTHN_COOKIE}=`))?.split("=").slice(1).join("=")
    const challenge = token ? await verifyChallengeToken(decodeURIComponent(token), "webauthn-login") : null
    if (!challenge) {
      return fail("INVALID_CHALLENGE", "No valid login ceremony in progress", 400)
    }

    const credential = await db.passkeyCredential.findUnique({
      where: { credentialId: parsed.data.id },
      include: { user: { include: { roles: { include: { role: true } } } } },
    })
    if (!credential) {
      await db.loginAttempt.create({ data: { email: "passkey:unknown-credential", success: false, ip, userAgent: req.headers.get("user-agent") ?? undefined } })
      return fail("INVALID_CREDENTIALS", "Unknown passkey", 401)
    }
    if (!credential.user.isActive) {
      return fail("DISABLED", "This account is disabled", 403)
    }

    const { rpID, origin } = deriveRp(req)
    let verification
    try {
      verification = await verifyAuthenticationResponse({
        response: parsed.data as unknown as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: credential.credentialId,
          publicKey: fromBase64(credential.publicKey),
          counter: credential.counter,
          ...(credential.transports ? { transports: JSON.parse(credential.transports) as string[] } : {}),
        },
      })
    } catch {
      return fail("VERIFICATION_FAILED", "Passkey could not be verified", 401)
    }

    if (!verification.verified) {
      await db.loginAttempt.create({ data: { email: credential.user.email, userId: credential.user.id, success: false, ip, userAgent: req.headers.get("user-agent") ?? undefined } })
      return fail("INVALID_CREDENTIALS", "Passkey could not be verified", 401)
    }

    // Success: update the credential + user state, issue the standard session.
    await db.passkeyCredential.update({
      where: { id: credential.id },
      data: { counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() },
    })
    const roleKeys = credential.user.roles.map((r) => r.role.key)
    await db.user.update({
      where: { id: credential.user.id },
      data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    })
    await db.loginAttempt.create({ data: { email: credential.user.email, userId: credential.user.id, success: true, ip, userAgent: req.headers.get("user-agent") ?? undefined } })
    await logAudit({ userId: credential.user.id, action: "LOGIN", entity: "User", entityId: credential.user.id, ip })

    const session = await signSession({
      sub: credential.user.id,
      email: credential.user.email,
      name: credential.user.fullName,
      nameAr: credential.user.fullNameAr ?? undefined,
      locale: credential.user.locale,
      roles: roleKeys,
      perms: resolveRolePerms(roleKeys),
    })

    const res = NextResponse.json({ ok: true, data: { mfaRequired: false, roles: roleKeys } })
    res.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 8 * 60 * 60,
    })
    res.cookies.set(WEBAUTHN_COOKIE, "", { path: "/", maxAge: 0 })
    return res
  })
}
