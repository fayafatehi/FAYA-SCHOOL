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
import { cookies } from "next/headers"

import { db } from "@/lib/prisma"
import { resolveRolePerms } from "@/lib/rbac"
import { SESSION_COOKIE, verifySessionToken, type SessionPayload } from "./session"

export async function getFreshSession(): Promise<SessionPayload | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null
  const session = await verifySessionToken(token)
  if (!session) return null

  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: { isActive: true, roles: { select: { role: { select: { key: true } } } } },
  })
  if (!user || !user.isActive) return null

  const roles = user.roles.map((r) => r.role.key)
  return { ...session, roles, perms: resolveRolePerms(roles) }
}
