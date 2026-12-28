/**
 * S1d — people who left before this repair.
 *
 * Lists every employee whose employment already ended (status TERMINATED) but
 * whose linked account is still open, and closes it by the same rules as the
 * live route: a pure staff account is closed (isActive false, calendar token
 * cleared, push subscriptions deleted); an employee who is also a parent or a
 * student here keeps the account but loses every staff role and keeps only
 * PARENT or STUDENT.
 *
 * Without --commit nothing is changed — only counted and listed, by employee
 * number (never by name). It prints numbers and employee numbers only.
 *
 * Run once on a database that already exists, after a backup:
 *   npx tsx prisma/changes/2026-12-28-leaver-accounts.ts          (dry run)
 *   npx tsx prisma/changes/2026-12-28-leaver-accounts.ts --commit (close them)
 * Safe to run twice: already-closed accounts are skipped the second time.
 */
import { Prisma } from "@prisma/client"

import { db } from "../../src/lib/prisma"

const FAMILY_ROLES = ["PARENT", "STUDENT"]

export async function closeLeaverAccounts(commit: boolean): Promise<{ listed: number; closed: number; rolesStripped: number; employeeNos: string[] }> {
  const employees = await db.employee.findMany({
    where: { status: "TERMINATED", userId: { not: null }, user: { isActive: true } },
    select: { id: true, employeeNo: true, userId: true },
    orderBy: { employeeNo: "asc" },
  })

  const employeeNos: string[] = []
  let closed = 0
  let rolesStripped = 0

  for (const employee of employees) {
    employeeNos.push(employee.employeeNo)
    if (!commit || !employee.userId) continue
    const done = await db.$transaction(async (tx: Prisma.TransactionClient) => {
      const user = await tx.user.findUnique({
        where: { id: employee.userId! },
        select: {
          id: true,
          isActive: true,
          guardian: { select: { id: true } },
          student: { select: { id: true } },
          roles: { select: { role: { select: { key: true } } } },
        },
      })
      if (!user || !user.isActive) return null
      const roleKeys = user.roles.map((r) => r.role.key)
      const familyRoles = roleKeys.filter((k) => FAMILY_ROLES.includes(k))
      if (user.guardian || user.student) {
        if (roleKeys.length !== familyRoles.length) {
          await tx.userRole.deleteMany({ where: { userId: user.id, role: { key: { notIn: FAMILY_ROLES } } } })
          return "staff-roles-removed"
        }
        return null
      }
      await tx.user.update({ where: { id: user.id }, data: { isActive: false, calendarToken: null } })
      await tx.pushSubscription.deleteMany({ where: { userId: user.id } })
      return "closed"
    })
    if (done === "closed") closed++
    if (done === "staff-roles-removed") rolesStripped++
  }

  return { listed: employees.length, closed, rolesStripped, employeeNos }
}

if (require.main === module) {
  const commit = process.argv.includes("--commit")
  closeLeaverAccounts(commit)
    .then(({ listed, closed, rolesStripped, employeeNos }) => {
      console.log(`employees whose employment ended but whose account is still open: ${listed}`)
      console.log(employeeNos.length ? `employee numbers: ${employeeNos.join(", ")}` : "employee numbers: (none)")
      if (commit) {
        console.log(`accounts closed now: ${closed}`)
        console.log(`accounts kept for family use, staff roles removed now: ${rolesStripped}`)
      } else {
        console.log("dry run — nothing was changed. Run again with --commit to close these accounts.")
      }
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
