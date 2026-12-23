#!/usr/bin/env node
/**
 * Legacy data import — students (P10-08). Reads a CSV matching
 * docs/import-templates/students.csv and validates it against the live schema:
 *   - required fields present and well-formed (name lengths, gender enum,
 *     ISO date of birth, phone shape)
 *   - classRoom resolved to an existing ClassRoom by name
 *   - duplicates: studentNo already in DB, or same fullName+dateOfBirth row
 *     in DB or twice within the file
 * Dry-run (default) prints a per-row report and exits non-zero if any row is
 * invalid — commit only happens with --commit, which inserts valid rows with
 * generated FAYA-STU-#### numbers inside one transaction.
 *
 * Usage:
 *   node scripts/faya-import-students.mjs docs/import-templates/students.csv
 *   node scripts/faya-import-students.mjs students.csv --commit
 */
import { PrismaClient } from "@prisma/client"

const [file, ...flags] = process.argv.slice(2)
if (!file) {
  console.error("Usage: node scripts/faya-import-students.mjs <csv> [--commit]")
  process.exit(1)
}
const commit = flags.includes("--commit")
const prisma = new PrismaClient()

const GENDERS = new Set(["MALE", "FEMALE"])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const PHONE = /^[+\d][\d\s-]{6,19}$/

function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim())
  const headers = lines[0].split(",").map((h) => h.trim())
  return lines.slice(1).map((line, i) => {
    const cells = line.split(",").map((c) => c.trim())
    const row = {}
    headers.forEach((h, idx) => (row[h] = cells[idx] ?? ""))
    return { row, lineNo: i + 2 }
  })
}

async function main() {
  const text = await import("node:fs").then((fs) => fs.readFileSync(file, "utf8"))
  const rows = parseCsv(text)
  const school = await prisma.school.findFirst()
  if (!school) throw new Error("School not configured — run the seed first")
  const classRooms = await prisma.classRoom.findMany({ include: { gradeLevel: true } })
  const byName = new Map(classRooms.map((c) => [c.name, c]))

  const existing = await prisma.student.findMany({
    select: { studentNo: true, fullName: true, dateOfBirth: true },
  })
  const dbKeys = new Set(existing.map((s) => `${s.fullName}|${s.dateOfBirth.toISOString().slice(0, 10)}`))
  const dbNos = new Set(existing.map((s) => s.studentNo))
  const seenInFile = new Set()

  const valid = []
  const issues = []
  for (const { row, lineNo } of rows) {
    const rowIssues = []
    const fullName = row.fullName ?? ""
    const dob = row.dateOfBirth ?? ""
    const key = `${fullName}|${dob}`
    if (fullName.length < 2 || fullName.length > 120) rowIssues.push("fullName must be 2-120 chars")
    if (!GENDERS.has(row.gender)) rowIssues.push("gender must be MALE or FEMALE")
    if (!ISO_DATE.test(dob) || Number.isNaN(Date.parse(dob))) rowIssues.push("dateOfBirth must be YYYY-MM-DD")
    if (row.guardianPhone && !PHONE.test(row.guardianPhone)) rowIssues.push("guardianPhone looks invalid")
    if (row.classRoom && !byName.has(row.classRoom)) rowIssues.push(`classRoom not found: "${row.classRoom}"`)
    if (row.studentNo && dbNos.has(row.studentNo)) rowIssues.push(`studentNo already exists: ${row.studentNo}`)
    if (ISO_DATE.test(dob)) {
      if (dbKeys.has(key)) rowIssues.push("student with same name+DOB already in DB")
      if (seenInFile.has(key)) rowIssues.push("duplicate row within file")
      seenInFile.add(key)
    }
    if (rowIssues.length) issues.push({ lineNo, fullName, issues: rowIssues })
    else valid.push(row)
  }

  console.log(`rows: ${rows.length} | valid: ${valid.length} | invalid: ${issues.length}`)
  for (const it of issues) console.log(`  line ${it.lineNo} "${it.fullName}": ${it.issues.join("; ")}`)

  if (!commit) {
    console.log("DRY RUN — no data written. Re-run with --commit to import the valid rows.")
  } else if (valid.length) {
    const count = await prisma.student.count()
    const created = await prisma.$transaction(
      valid.map((row, i) =>
        prisma.student.create({
          data: {
            schoolId: school.id,
            studentNo: row.studentNo || `FAYA-STU-${String(count + i + 1).padStart(4, "0")}`,
            fullName: row.fullName,
            fullNameAr: row.fullNameAr || null,
            gender: row.gender,
            dateOfBirth: new Date(row.dateOfBirth),
            nationality: row.nationality || null,
            bloodType: row.bloodType || null,
            medicalNotes: row.medicalNotes || null,
            status: "ACTIVE",
            currentClassRoomId: row.classRoom ? byName.get(row.classRoom).id : undefined,
          },
        }),
      ),
    )
    console.log(`COMMITTED: ${created.length} students imported (FAYA-STU-${String(count + 1).padStart(4, "0")} …)`)
  } else {
    console.log("nothing valid to import")
  }
  process.exitCode = issues.length && !commit ? 1 : 0
}

main()
  .catch((e) => {
    console.error("import failed:", e.message)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
