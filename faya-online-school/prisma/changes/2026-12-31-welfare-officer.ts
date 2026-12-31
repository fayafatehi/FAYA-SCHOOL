/**
 * K1 (plan v3) — adds the WELFARE_OFFICER role ("Student Welfare Officer" /
 * "مسؤول رعاية الطلاب") and the concerns:manage permission to a database
 * that already exists, from the catalog in src/lib/rbac.ts. Nothing else
 * changes: existing roles keep their permissions, and no user is given the
 * role automatically. Naming the school's officer and backup happens on the
 * Settings page.
 *
 * Safe to run twice: the second run finds everything present and changes
 * nothing. (The demo officers welfare@faya.school and welfare2@faya.school
 * come from `npm run seed`, which is demo data only and never runs in
 * production.)
 *
 * Run once on a database that already exists, after the concerns SQL file
 * and after a backup:
 *   npx tsx prisma/changes/2026-12-31-welfare-officer.ts
 */
import { createRoles } from "../../src/lib/setup"
import { db } from "../../src/lib/prisma"

export async function addWelfareOfficer(): Promise<{ rolesAdded: number; permissionsAdded: number; linksAdded: number }> {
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
  addWelfareOfficer()
    .then(({ rolesAdded, permissionsAdded, linksAdded }) => {
      console.log(`roles created now: ${rolesAdded} (expected 1: WELFARE_OFFICER — 0 when it already exists)`)
      console.log(`permissions created now: ${permissionsAdded} (expected 1: concerns:manage — 0 when it already exists)`)
      console.log(`role-permission links created now: ${linksAdded} (expected 4 — 0 when they already exist)`)
      console.log("safe to run again — nothing else was changed.")
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
