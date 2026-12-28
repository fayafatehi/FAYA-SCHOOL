/**
 * S3 — adds the HEALTH_OFFICER role ("Health Officer / School Nurse" /
 * "مسؤول الصحة / الممرض المدرسي") and the two health permissions
 * (health:read, health:manage) to a database that already exists, from the
 * catalog in src/lib/rbac.ts. Nothing else changes: existing roles keep
 * their permissions, and no user is given the role automatically.
 *
 * Safe to run twice: the second run finds everything present and changes
 * nothing. (The demo nurse user nurse@faya.school comes from `npm run seed`,
 * which is demo data only and never runs in production.)
 *
 * Run once on a database that already exists, after a backup:
 *   npx tsx prisma/changes/2026-12-28-health-officer.ts
 */
import { createRoles } from "../../src/lib/setup"
import { db } from "../../src/lib/prisma"

export async function addHealthOfficer(): Promise<{ rolesAdded: number; permissionsAdded: number; linksAdded: number }> {
  const rolesBefore = await db.role.count()
  const permissionsBefore = await db.permission.count()
  const linksBefore = await db.rolePermission.count()

  await createRoles(db)

  const rolesAdded = (await db.role.count()) - rolesBefore
  const permissionsAdded = (await db.permission.count()) - permissionsBefore
  const linksAdded = (await db.rolePermission.count()) - linksBefore
  return { rolesAdded, permissionsAdded, linksAdded }
}

if (require.main === module) {
  addHealthOfficer()
    .then(({ rolesAdded, permissionsAdded, linksAdded }) => {
      console.log(`roles created now: ${rolesAdded} (expected 1: HEALTH_OFFICER — 0 when it already exists)`)
      console.log(`permissions created now: ${permissionsAdded} (expected 2: health:read, health:manage — 0 when they already exist)`)
      console.log(`role-permission links created now: ${linksAdded} (expected 4 — 0 when they already exist)`)
      console.log("safe to run again — nothing else was changed.")
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
