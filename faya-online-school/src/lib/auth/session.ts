// Session management: signed JWT (HS256 via jose) in an httpOnly cookie.
import { SignJWT, jwtVerify } from "jose"
import { cookies } from "next/headers"

export const SESSION_COOKIE = "faya_session"
export const MFA_COOKIE = "faya_mfa"
export const SESSION_HOURS = 8
export const MFA_MINUTES = 5

export interface SessionPayload {
  sub: string
  email: string
  name: string
  nameAr?: string
  locale: string
  roles: string[]
  perms: string[]
  [key: string]: unknown
}

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET missing or too short (min 32 chars)")
  }
  return new TextEncoder().encode(secret)
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload, typ: "session" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(secretKey())
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey())
    if (payload.typ !== "session") return null
    return payload as unknown as SessionPayload
  } catch {
    return null
  }
}

export async function signMfaToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, typ: "mfa" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MFA_MINUTES}m`)
    .sign(secretKey())
}

export async function verifyMfaToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey())
    if (payload.typ !== "mfa") return null
    return String(payload.sub)
  } catch {
    return null
  }
}

/** Read + verify the session cookie in a server component / route handler. */
export async function getSession(): Promise<SessionPayload | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null
  return verifySessionToken(token)
}
