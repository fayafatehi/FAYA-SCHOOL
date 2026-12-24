// FUT-03 batch 1: passkey registration — verify + store.
//
// POST /api/v1/auth/passkey/register
//   Any active session. Body: RegistrationResponseJSON from the browser.
//   Verifies against the challenge cookie, then stores the credential
//   (public key, counter, transports, device type). Audit-logged.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { deriveRp, verifyChallengeToken, toBase64, WEBAUTHN_COOKIE } from "@/lib/webauthn"
import { verifyRegistrationResponse } from "@simplewebauthn/server"
import { logAudit, getClientIp } from "@/lib/audit"
import { z } from "zod"

const registerSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("public-key"),
    response: z.object({ clientDataJSON: z.string().min(1), attestationObject: z.string().min(1) }).passthrough(),
  })
  .passthrough()

/** POST /api/v1/auth/passkey/register */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const parsed = registerSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }

    const cookie = req.headers.get("cookie") ?? ""
    const token = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${WEBAUTHN_COOKIE}=`))?.split("=").slice(1).join("=")
    const challenge = token ? await verifyChallengeToken(decodeURIComponent(token), "webauthn-register") : null
    if (!challenge || challenge.userId !== g.session.sub) {
      return fail("INVALID_CHALLENGE", "No valid registration ceremony in progress", 400)
    }

    const { rpID, origin } = deriveRp(req)
    let verification
    try {
      verification = await verifyRegistrationResponse({
        response: parsed.data as unknown as Parameters<typeof verifyRegistrationResponse>[0]["response"],
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false,
      })
    } catch {
      return fail("VERIFICATION_FAILED", "Passkey registration could not be verified", 400)
    }

    if (!verification.verified || !verification.registrationInfo) {
      return fail("VERIFICATION_FAILED", "Passkey registration could not be verified", 400)
    }

    const info = verification.registrationInfo
    await db.passkeyCredential.create({
      data: {
        userId: g.session.sub,
        credentialId: info.credential.id,
        publicKey: toBase64(info.credential.publicKey),
        counter: info.credential.counter,
        transports: info.credential.transports ? JSON.stringify(info.credential.transports) : null,
        deviceType: info.credentialDeviceType,
        backedUp: info.credentialBackedUp,
      },
    })
    await logAudit({ userId: g.session.sub, action: "PASSKEY_REGISTERED", entity: "PasskeyCredential", entityId: info.credential.id, ip: getClientIp(req) })

    const res = ok({ verified: true, deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp })
    res.cookies.set(WEBAUTHN_COOKIE, "", { path: "/", maxAge: 0 })
    return res
  })
}
