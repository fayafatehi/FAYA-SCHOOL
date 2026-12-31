// K1 (plan v3): who may read reported concerns.
//
// The check is on the two NAMED PEOPLE (School.welfareOfficerUserId /
// welfareBackupUserId), on the server, in this one function — used by every
// route and page that touches concerns. It is deliberately NOT a permission
// check: concerns:manage only marks the welfare-officer ROLE; a named officer
// whose account is closed reads nothing; a school administrator, a teacher,
// and even SUPER_ADMIN (whose role holds "*") read nothing, because the check
// never asks for permissions.
//
// Two narrow exceptions, both required by the reporting rules:
//  - a report ABOUT one of the two named people is hidden from that person
//    entirely — they may not even see a count — and goes to the other named
//    person and to the PRINCIPAL;
//  - while nobody is named, reports still save and the principal reads them.
//
// A staff member who is also a parent gets whatever each rule gives them on
// its own: reading concerns follows the staff identity, "my reports" follows
// their own user id. Nothing here mixes the two.
import { db } from "@/lib/prisma"
import { K1_SETTINGS } from "@/lib/concern-settings"

export type ConcernReader = "OFFICER" | "BACKUP"

/** The named person this user is, when their account is still open. */
export async function namedConcernRole(userId: string, schoolId?: string): Promise<ConcernReader | null> {
  const school = schoolId
    ? await db.school.findUnique({ where: { id: schoolId }, select: { welfareOfficerUserId: true, welfareBackupUserId: true } })
    : await db.school.findFirst({ select: { welfareOfficerUserId: true, welfareBackupUserId: true } })
  if (!school) return null
  if (school.welfareOfficerUserId === userId || school.welfareBackupUserId === userId) {
    const user = await db.user.findUnique({ where: { id: userId }, select: { isActive: true } })
    if (!user?.isActive) return null
    return school.welfareOfficerUserId === userId ? "OFFICER" : "BACKUP"
  }
  return null
}

/** True when the school named a welfare officer AND a backup, both on open
 *  accounts — a dangling id counts as nobody-named, so reports always have a
 *  reader. Reports can always be filed; this only decides who reads them. */
export async function welfareAssignmentComplete(schoolId?: string): Promise<{ officerUserId: string | null; backupUserId: string | null; complete: boolean }> {
  const school = schoolId
    ? await db.school.findUnique({ where: { id: schoolId }, select: { welfareOfficerUserId: true, welfareBackupUserId: true } })
    : await db.school.findFirst({ select: { welfareOfficerUserId: true, welfareBackupUserId: true } })
  if (!school) return { officerUserId: null, backupUserId: null, complete: false }
  const ids = [school.welfareOfficerUserId, school.welfareBackupUserId]
  if (!ids[0] || !ids[1] || ids[0] === ids[1]) {
    return { officerUserId: ids[0] ?? null, backupUserId: ids[1] ?? null, complete: false }
  }
  const users = await db.user.findMany({
    where: { id: { in: ids as string[] }, isActive: true },
    select: { id: true },
  })
  return { officerUserId: ids[0], backupUserId: ids[1], complete: users.length === 2 }
}

/** True when this user may open ONE report: a named person who is not the
 *  one the report is about, or the principal for reports about the named
 *  people and for every report while nobody is named. */
export async function mayReadConcernReport(userId: string, report: { aboutOfficer: string | null }, roles?: string[]): Promise<boolean> {
  const named = await namedConcernRole(userId)
  // L1.1: the person a report is about NEVER reads it, whatever other roles
  // they hold — the principal rule below must not rescue them.
  if (named && report.aboutOfficer === named) return false
  if (named) return true
  if (report.aboutOfficer) {
    // About one of the named people: the other named person (handled above)
    // and the principal — by role key, never through "*".
    return Boolean(roles?.includes("PRINCIPAL"))
  }
  const { complete } = await welfareAssignmentComplete()
  if (!complete) return Boolean(roles?.includes("PRINCIPAL"))
  return false
}

/** The Prisma `where` for everything this user may see in the inbox. Call
 *  only after the route has checked the caller is allowed in (a named person,
 *  or a principal while reports are routed to them) — the fallback is an
 *  honest empty answer, never a leak. */
export async function concernInboxWhere(userId: string, roles?: string[]): Promise<Record<string, unknown>> {
  const named = await namedConcernRole(userId)
  if (named) {
    // L1.1: the person the report is about sees nothing — not even a count,
    // not even when they also hold PRINCIPAL. SQL's `<>` never matches NULL,
    // so the plain rows are listed explicitly.
    return { OR: [{ aboutOfficer: null }, { aboutOfficer: { not: named } }] }
  }
  const { complete } = await welfareAssignmentComplete()
  if (!complete && roles?.includes("PRINCIPAL")) return {}
  // Principals see only the reports routed away from a named person.
  if (roles?.includes("PRINCIPAL")) return { NOT: { aboutOfficer: null } }
  return { id: "none" }
}

/** The school's welfare work phone, entered on the Settings page — shown on
 *  the report form, the Safety page and the rate-limit refusal. */
export async function welfareWorkPhone(): Promise<string | null> {
  const setting = await db.setting.findUnique({ where: { key: K1_SETTINGS.workPhone } })
  const phone = setting?.value?.trim()
  return phone || null
}
