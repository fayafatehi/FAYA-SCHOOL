// FUT-03 batch 1: WebAuthn passkey authentication helpers.
//
// Registration/authentication ceremonies run through @simplewebauthn/server.
// The ceremony challenge travels in a short-lived signed JWT cookie (same
// HS256/AUTH_SECRET scheme as the session) so no schema change is needed for
// challenge storage. Relying-party ID/origin are derived from the request
// headers so the same code works on localhost, a LAN host or a real domain.
import { SignJWT, jwtVerify } from "jose"

export const WEBAUTHN_COOKIE = "faya_webauthn"
export const WEBAUTHN_MINUTES = 5
export const RP_NAME = "Faya Online School"

/** rpID + expected origin from the incoming request (proxy-aware). */
export function deriveRp(req: Request): { rpID: string; origin: string } {
  const host = req.headers.get("host") ?? new URL(req.url).host
  const proto = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")).split(",")[0].trim()
  return { rpID: host.split(":")[0], origin: `${proto}://${host}` }
}

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET missing or too short (min 32 chars)")
  }
  return new TextEncoder().encode(secret)
}

export type WebAuthnChallengeType = "webauthn-register" | "webauthn-login"

export interface ChallengePayload {
  challenge: string
  typ: WebAuthnChallengeType
  userId?: string
}

/** Signed challenge token — bound to the ceremony type (and user when known). */
export async function signChallengeToken(data: ChallengePayload): Promise<string> {
  return new SignJWT({ ...data })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${WEBAUTHN_MINUTES}m`)
    .sign(secretKey())
}

export async function verifyChallengeToken(token: string, type: WebAuthnChallengeType): Promise<ChallengePayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey())
    if (payload.typ !== type) return null
    if (typeof payload.challenge !== "string") return null
    return payload as unknown as ChallengePayload
  } catch {
    return null
  }
}

export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64")
}

export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(value, "base64")
  const out = new Uint8Array(buf.byteLength)
  out.set(buf)
  return out
}

/** Stored rows → allowCredentials entries (credentialId is base64url already). */
export function buildAllowCredentials(rows: { credentialId: string; transports: string | null }[]): { id: string; transports?: string[] }[] {
  return rows.map((r) => ({
    id: r.credentialId,
    ...(r.transports ? { transports: JSON.parse(r.transports) as string[] } : {}),
  }))
}
