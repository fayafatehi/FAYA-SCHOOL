// FUT-03 batch 1: passkey login — ceremony options.
//
// GET /api/v1/auth/passkey/login-options?email=...
//   Public. With an email, scopes the ceremony to that user's passkeys;
//   without one, allows any discoverable credential (username-less sign-in).
//   Sets a signed challenge cookie bound to "webauthn-login".
import { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { ok, handle } from "@/lib/api"
import { deriveRp, buildAllowCredentials, signChallengeToken, WEBAUTHN_COOKIE } from "@/lib/webauthn"
import { generateAuthenticationOptions } from "@simplewebauthn/server"

/** GET /api/v1/auth/passkey/login-options */
export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url)
    const email = url.searchParams.get("email")?.trim().toLowerCase()

    let allowCredentials: { id: string; transports?: string[] }[] = []
    let userId: string | undefined
    if (email) {
      const user = await db.user.findUnique({
        where: { email },
        select: { id: true, passkeys: { select: { credentialId: true, transports: true } } },
      })
      if (user) {
        userId = user.id
        allowCredentials = buildAllowCredentials(user.passkeys)
      }
      // Unknown email → same empty-ceremony response as for known users
      // without passkeys; never leaks which emails exist.
    }

    const options = await generateAuthenticationOptions({
      rpID: deriveRp(req).rpID,
      allowCredentials,
      userVerification: "preferred",
    })

    const token = await signChallengeToken({ challenge: options.challenge, typ: "webauthn-login", ...(userId ? { userId } : {}) })
    const res = ok(options)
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
