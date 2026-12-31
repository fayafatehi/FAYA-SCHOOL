/**
 * K3 (plan v3) — adds the messages:review permission and links it to the
 * SCHOOL_ADMIN and PRINCIPAL roles, for databases that already exist. No
 * other role gets it, and a SUPER_ADMIN account that does not itself hold
 * SCHOOL_ADMIN or PRINCIPAL never gains it (the review routes check the
 * roles, not the permission alone).
 *
 * Safe to run twice: the second run finds everything present and changes
 * nothing. (createRoles alone would NOT add the links: it only fills the
 * role-permission links of roles it creates, and these two roles already
 * exist — so the links are added explicitly here.)
 *
 * Run once on a database that already exists, after the message-review SQL
 * file and after a backup:
 *   npx tsx prisma/changes/2026-12-31-message-review-permission.ts
 */
import { createRoles } from "../../src/lib/setup"
import { db } from "../../src/lib/prisma"

export async function addMessageReviewPermission(): Promise<{ permissionsAdded: number; linksAdded: number }> {
  const permissionsBefore = await db.permission.count()
  const linksBefore = await db.rolePermission.count()

  await createRoles(db)

  // Link messages:review to the two existing roles explicitly.
  const permission = await db.permission.findUnique({ where: { key: "messages:review" }, select: { id: true } })
  if (!permission) throw new Error("messages:review is missing after createRoles — the catalog in src/lib/rbac.ts changed")
  const roles = await db.role.findMany({ where: { key: { in: ["SCHOOL_ADMIN", "PRINCIPAL"] } }, select: { id: true, key: true } })
  for (const role of roles) {
    const existing = await db.rolePermission.findFirst({ where: { roleId: role.id, permissionId: permission.id }, select: { id: true } })
    if (!existing) {
      await db.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } })
    }
  }

  const permissionsAdded = (await db.permission.count()) - permissionsBefore
  const linksAdded = (await db.rolePermission.count()) - linksBefore
  return { permissionsAdded, linksAdded }
}

if (require.main === module) {
  addMessageReviewPermission()
    .then(({ permissionsAdded, linksAdded }) => {
      console.log(`permissions created now: ${permissionsAdded} (expected 1: messages:review — 0 when it already exists)`)
      console.log(`role-permission links created now: ${linksAdded} (expected 2: SCHOOL_ADMIN, PRINCIPAL — 0 when they already exist)`)
      console.log("safe to run again — nothing else was changed.")
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
