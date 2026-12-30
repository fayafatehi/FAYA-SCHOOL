// Who may change whose roles and account.
//  - Only a Super Administrator may touch a Super Administrator's account.
//  - Nobody changes their own roles.
//  - Nobody hands out a role that can do more than they can themselves.
import { hasPermission, resolveRolePerms } from "@/lib/rbac"

type Actor = { sub: string; roles: string[] }

export const SUPER_ADMIN = "SUPER_ADMIN"

/**
 * S3: a school administrator must be able to hand the health role to someone
 * without seeing the data themselves. These two permissions are the ONLY ones
 * an actor may grant without holding them — every other gap still refuses the
 * grant (nobody hands out a role that can do more than they can, except here,
 * on purpose, for the health card).
 */
const GRANT_WITHOUT_HOLDING = new Set(["health:read", "health:manage"])

/** True when the actor holds every permission the role gives. */
export function canGrantRole(actorRoles: string[], roleKey: string): boolean {
  if (actorRoles.includes(SUPER_ADMIN)) return true
  if (roleKey === SUPER_ADMIN) return false
  const own = resolveRolePerms(actorRoles)
  const missing = resolveRolePerms([roleKey]).filter(
    (permission) => !GRANT_WITHOUT_HOLDING.has(permission) && !hasPermission(own, permission)
  )
  return missing.length === 0
}

/** Reason this account may not be edited by the actor, or null. */
export function accountEditProblem(actor: Actor, targetRoles: string[]): string | null {
  if (targetRoles.includes(SUPER_ADMIN) && !actor.roles.includes(SUPER_ADMIN)) {
    return "Only a super administrator can change this account"
  }
  return null
}

/** Reason the role change is not allowed, or null. Keeping the same roles is fine. */
export function roleChangeProblem(actor: Actor, targetUserId: string | null, currentRoles: string[], nextRoles: string[]): string | null {
  const added = nextRoles.filter((r) => !currentRoles.includes(r))
  const removed = currentRoles.filter((r) => !nextRoles.includes(r))
  if (added.length === 0 && removed.length === 0) return null
  if (targetUserId === actor.sub) return "You cannot change your own roles"
  const tooStrong = added.filter((r) => !canGrantRole(actor.roles, r))
  if (tooStrong.length > 0) return `You cannot give a role that can do more than your own: ${tooStrong.join(", ")}`
  return null
}

/**
 * S1: ending an employment follows the same family of rules as changing roles.
 * Nobody ends their own employment here, and only a super administrator ends a
 * super administrator's. Returns the reason, or null when it may go ahead.
 */
export function terminationProblem(actor: Actor, targetRoles: string[], targetUserId: string | null): string | null {
  if (targetUserId === actor.sub) return "You cannot end your own employment here"
  if (targetRoles.includes(SUPER_ADMIN) && !actor.roles.includes(SUPER_ADMIN)) {
    return "Only a super administrator can end a super administrator's employment"
  }
  return null
}
