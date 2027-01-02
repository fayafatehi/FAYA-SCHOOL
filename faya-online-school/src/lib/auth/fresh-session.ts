// The one way a request proves who it is: the signed cookie is checked, then
// the account itself — it must still exist and be active — and the roles are
// taken from today's database, not from the login-time token.
//
// S1: an employee who left can hold a token that is still valid for the rest
// of its 8 hours. guard() already re-checked the database on every API route,
// but pages and layouts read the token alone (getSession), so a closed account
// kept opening /admin/students/<id> and every other screen for hours. Every
// page and layout now calls getFreshSession(); the sign-out route is the only
// place that may keep reading the bare token (it must work for anyone).
//
// U1: the token carries the session version it was signed with (sv). When the
// account's version is higher, every session signed before is over — a token
// WITHOUT a version counts as 0, so nobody is signed out by the update. The
// same read decides the two-step gate: a person whose staff role must set up
// two-step sign-in carries mfaSetupRequired on the session, and every page
// leads to the set-up page while every API route answers 403
// MFA_SETUP_REQUIRED (see mfa-gate.ts and guard()).
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { db } from "@/lib/prisma"
import { resolveRolePerms } from "@/lib/rbac"
import { mfaSetupRequiredFor } from "./mfa-gate"
import { SESSION_COOKIE, verifySessionToken, type SessionPayload } from "./session"
import { hiddenAreas, isAreaOff } from "@/lib/areas"

export async function getFreshSession(): Promise<SessionPayload | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null
  const session = await verifySessionToken(token)
  if (!session) return null

  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: {
      isActive: true,
      sessionVersion: true,
      mfaEnabled: true,
      roles: { select: { role: { select: { key: true } } } },
    },
  })
  if (!user || !user.isActive) return null

  // U1: a token from before a version raise is over.
  if ((session.sv ?? 0) !== user.sessionVersion) return null

  const roles = user.roles.map((r) => r.role.key)
  return {
    ...session,
    roles,
    perms: resolveRolePerms(roles),
    sv: user.sessionVersion,
    mfaSetupRequired: await mfaSetupRequiredFor(db, roles, user.mfaEnabled),
  }
}

/**
 * The one helper pages and layouts use: no session → the sign-in page; a
 * person whose role must set up two-step sign-in → the set-up page. Never a
 * per-page check.
 */
export async function requireFreshSession(next: string): Promise<SessionPayload> {
  const session = await getFreshSession()
  if (!session) redirect(`/login?next=${encodeURIComponent(next)}`)
  if (session.mfaSetupRequired) redirect("/portal/security?setup=1")
  // U4: a hidden area's page says the school does not use it — for
  // SUPER_ADMIN too. One read per request.
  if (isAreaOff(next, "page", await hiddenAreas(db))) redirect("/area-off")
  return session
}
