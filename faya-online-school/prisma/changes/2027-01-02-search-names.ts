/**
 * T1 — fill searchName on the five people models (Student, Guardian,
 * Employee, User, AdmissionApplication) from the names they already carry.
 *
 * Until this ran, old rows cannot be found by the folded search — run it
 * RIGHT AFTER prisma/changes/2027-01-02-name-parts-searchName.*.sql. Safe to
 * run twice: rows whose searchName is already right are skipped. It prints
 * counts only — no names.
 *
 *   npx tsx prisma/changes/2027-01-02-search-names.ts
 */
import { db } from "../../src/lib/prisma"
import { requiredNameColumns } from "../../src/lib/name-search"

async function main() {
  const counts: Record<string, { total: number; filled: number }> = {}

  const students = await db.student.findMany({ select: { id: true, fullName: true, fullNameAr: true, searchName: true } })
  let filled = 0
  for (const row of students) {
    const next = requiredNameColumns({ fullName: row.fullName, fullNameAr: row.fullNameAr }).searchName
    if (next !== row.searchName) {
      await db.student.update({ where: { id: row.id }, data: { searchName: next } })
      filled++
    }
  }
  counts.Student = { total: students.length, filled }

  const guardians = await db.guardian.findMany({ select: { id: true, fullName: true, fullNameAr: true, searchName: true } })
  filled = 0
  for (const row of guardians) {
    const next = requiredNameColumns({ fullName: row.fullName, fullNameAr: row.fullNameAr }).searchName
    if (next !== row.searchName) {
      await db.guardian.update({ where: { id: row.id }, data: { searchName: next } })
      filled++
    }
  }
  counts.Guardian = { total: guardians.length, filled }

  const employees = await db.employee.findMany({ select: { id: true, fullName: true, fullNameAr: true, searchName: true } })
  filled = 0
  for (const row of employees) {
    const next = requiredNameColumns({ fullName: row.fullName, fullNameAr: row.fullNameAr }).searchName
    if (next !== row.searchName) {
      await db.employee.update({ where: { id: row.id }, data: { searchName: next } })
      filled++
    }
  }
  counts.Employee = { total: employees.length, filled }

  const users = await db.user.findMany({ select: { id: true, fullName: true, fullNameAr: true, searchName: true } })
  filled = 0
  for (const row of users) {
    const next = requiredNameColumns({ fullName: row.fullName, fullNameAr: row.fullNameAr }).searchName
    if (next !== row.searchName) {
      await db.user.update({ where: { id: row.id }, data: { searchName: next } })
      filled++
    }
  }
  counts.User = { total: users.length, filled }

  const applications = await db.admissionApplication.findMany({ select: { id: true, fullName: true, fullNameAr: true, searchName: true } })
  filled = 0
  for (const row of applications) {
    const next = requiredNameColumns({ fullName: row.fullName, fullNameAr: row.fullNameAr }).searchName
    if (next !== row.searchName) {
      await db.admissionApplication.update({ where: { id: row.id }, data: { searchName: next } })
      filled++
    }
  }
  counts.AdmissionApplication = { total: applications.length, filled }

  console.log("searchName backfill (counts only):")
  for (const [model, c] of Object.entries(counts)) {
    console.log(`${model}: ${c.filled} of ${c.total} rows filled`)
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
