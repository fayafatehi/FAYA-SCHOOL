// U1: the two-step sign-in gate. A school can REQUIRE two-step sign-in for
// staff roles (a Setting, empty at first). A person with such a role and
// without two-step sign-in can sign in, but every page leads to the set-up
// page and every API route answers 403 MFA_SETUP_REQUIRED — except the few
// this file names, so the set-up itself, the sign-out and the public result
// routes still work. The check lives here and is called from getFreshSession
// and guard — never from single routes.
import { Prisma, PrismaClient } from "@prisma/client"

import { db } from "@/lib/prisma"

type Client = Prisma.TransactionClient | PrismaClient

export const MFA_REQUIRED_SETTING_KEY = "mfa_required_roles"

/** The staff roles a school may require two-step sign-in for. STUDENT and
 *  PARENT are never in the list to choose from. */
export const MFA_REQUIRED_CHOICES = [
  "SUPER_ADMIN",
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "EXAM_OFFICER",
  "COUNSELOR",
  "TEACHER",
  "ACADEMIC_MANAGER",
  "ACCOUNTANT",
  "HR_MANAGER",
  "HEALTH_OFFICER",
  "WELFARE_OFFICER",
  "IT_SUPPORT",
  "RECEPTION",
  "LIBRARIAN",
  "TRANSPORT_MANAGER",
] as const

/** API paths that stay open for a person who must set up two-step sign-in:
 *  what the set-up, the sign-out need (the language switch is a cookie, no
 *  route). The provider result routes are added by their own constant below
 *  so a webhook never stalls behind somebody's set-up. */
export const MFA_SETUP_ALLOWED_PATHS = [
  "/api/v1/auth/logout",
  "/api/v1/auth/password",
  "/api/v1/auth/mfa",
  "/api/v1/auth/mfa/setup",
  "/api/v1/auth/mfa/confirm",
  "/api/v1/auth/mfa/disable",
  "/api/v1/auth/mfa/recovery",
  "/api/v1/auth/sessions",
  "/api/v1/auth/passkey/login-options",
  // U3: provider result routes stay open for everybody.
  "/api/v1/notify/webhooks/",
]

export function mfaSetupAllowedPath(pathname: string): boolean {
  return MFA_SETUP_ALLOWED_PATHS.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)))
}

/** The staff role keys the school requires, from the Setting. Empty at first. */
export async function mfaRequiredRoles(client: Client): Promise<string[]> {
  const row = await client.setting.findUnique({ where: { key: MFA_REQUIRED_SETTING_KEY } })
  if (!row) return []
  try {
    const parsed = JSON.parse(row.value)
    return Array.isArray(parsed) ? parsed.filter((r: unknown) => typeof r === "string") : []
  } catch {
    return []
  }
}

/** True when the session's roles intersect the school's required roles and
 *  the account has not set up two-step sign-in yet. A passkey does not count
 *  as set up — the password would still open the account without it. */
export async function mfaSetupRequiredFor(
  client: Client,
  roles: string[],
  mfaEnabled: boolean,
): Promise<boolean> {
  if (mfaEnabled) return false
  const required = await mfaRequiredRoles(client)
  if (required.length === 0) return false
  return roles.some((r) => required.includes(r))
}

/** The gate for THIS request, read once. */
export async function mfaGate(sessionRoles: string[], userMfaEnabled: boolean): Promise<boolean> {
  return mfaSetupRequiredFor(db, sessionRoles, userMfaEnabled)
}
