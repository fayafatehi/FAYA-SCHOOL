// Session management: signed JWT (HS256 via jose) in an httpOnly cookie.
import { SignJWT, jwtVerify } from "jose"
import { cookies } from "next/headers"
import { Prisma, PrismaClient } from "@prisma/client"
import { authSecretKey } from "./secret"

type DbClient = Prisma.TransactionClient | PrismaClient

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
  /** U1: the session version the token was signed with. */
  sv?: number
  /** U1: true when the account's staff role must set up two-step sign-in. */
  mfaSetupRequired?: boolean
  [key: string]: unknown
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload, typ: "session" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(authSecretKey())
}

/** The cookie options every route that issues a session uses. */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 8 * 60 * 60,
}

// U1: the ONE way a session is built. All three sign-in routes go through
// this function: the account and its roles come from the database right now,
// and the token carries the session version the account is at.
export async function signSessionForUser(db: DbClient, userId: string): Promise<string | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { roles: { include: { role: { select: { key: true } } } } },
  })
  if (!user || !user.isActive) return null
  const roles = user.roles.map((r) => r.role.key)
  const { resolveRolePerms } = await import("@/lib/rbac")
  return signSession({
    sub: user.id,
    email: user.email,
    name: user.fullName,
    nameAr: user.fullNameAr ?? undefined,
    locale: user.locale,
    roles,
    perms: resolveRolePerms(roles),
    sv: user.sessionVersion,
  })
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, authSecretKey())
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
    .sign(authSecretKey())
}

export async function verifyMfaToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, authSecretKey())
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
