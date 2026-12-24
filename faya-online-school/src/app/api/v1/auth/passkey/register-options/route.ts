// FUT-03 batch 1: passkey registration — ceremony options.
//
// GET /api/v1/auth/passkey/register-options
//   Any active session. Returns PublicKeyCredentialCreationOptionsJSON and
//   sets a signed challenge cookie bound to "webauthn-register" + the user.
import { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { deriveRp, buildAllowCredentials, signChallengeToken, WEBAUTHN_COOKIE, RP_NAME } from "@/lib/webauthn"
import { generateRegistrationOptions } from "@simplewebauthn/server"

/** GET /api/v1/auth/passkey/register-options */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const existing = await db.passkeyCredential.findMany({
      where: { userId: g.session.sub },
      select: { credentialId: true, transports: true },
    })

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: deriveRp(req).rpID,
      userID: new TextEncoder().encode(g.session.sub),
      userName: g.session.email,
      userDisplayName: g.session.name,
      attestationType: "none",
      excludeCredentials: buildAllowCredentials(existing),
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
    })

    const token = await signChallengeToken({ challenge: options.challenge, typ: "webauthn-register", userId: g.session.sub })
    const res = ok(options) as NextResponse
    res.cookies.set(WEBAUTHN_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 5 * 60,
    })
    return res
  })
}
