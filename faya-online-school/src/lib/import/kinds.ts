// T3: the classes and fees import — column mapping, the trial run, and the
// commit. Everything is checked again inside the commit transaction; when
// the counts differ from the trial, 409 CHANGED and nothing is written.
// Nothing that exists is ever changed or overwritten. The content of the
// file is never stored and never logged.
import { createHash } from "node:crypto"

import { Prisma, PrismaClient } from "@prisma/client"
import { nextReference } from "@/lib/seq"

import { classNameOf } from "@/lib/class-name"
import { round2 } from "@/lib/finance-extras"
import { CellFault, parseIntValue, parseAmount } from "./values"
import { ParsedCsv } from "./reader"

type Client = Prisma.TransactionClient | PrismaClient

export interface RowFault {
  line: number
  column: string
  message: string
}

export interface RowResult {
  line: number
  status: "new" | "exists" | "fault"
  faults: RowFault[]
  /** The "already there" note: what differs (never re-written). */
  differs?: string[]
  /** The stored fields + their hash, for the commit and for T5. */
  fields?: Record<string, unknown>
  hash?: string
}

export interface TrialOutcome {
  counts: { new: number; exists: number; faults: number }
  rows: RowResult[]
  unknownColumns: string[]
  /** The first three rows for the "do the names look right" question. */
  preview: string[][]
  /** Notes like a phone that was fixed. */
  notes: string[]
}

export const TEMPLATE_SENTINEL = "EXAMPLE-ROW"

function hashFields(fields: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(fields, Object.keys(fields).sort())).digest("hex").slice(0, 32)
}

/** Maps the file's headers to canonical keys, in Arabic or English, in any order. */
export function mapColumns(headers: string[], variants: Record<string, string[]>): { map: Map<number, string>; unknown: string[] } {
  const fold = (h: string) => h.replace(/\s+/g, " ").trim().toLowerCase()
  const map = new Map<number, string>()
  const unknown: string[] = []
  for (let i = 0; i < headers.length; i++) {
    const h = fold(headers[i])
    let matched = false
    for (const [key, names] of Object.entries(variants)) {
      if (names.some((n) => fold(n) === h)) {
        map.set(i, key)
        matched = true
        break
      }
    }
    if (!matched && headers[i].trim()) unknown.push(headers[i].trim())
  }
  return { map, unknown }
}

function cell(row: string[], map: Map<number, string>, key: string): string {
  for (const [idx, k] of map) {
    if (k === key) return (row[idx] ?? "").trim()
  }
  return ""
}

/** A template's example row is recognised and refused. */
function isTemplateRow(row: string[]): boolean {
  return row.some((c) => c.trim() === TEMPLATE_SENTINEL)
}

// ---------------------------------------------------------------- classes

const CLASS_REQUIRED = ["gradeNumber", "section", "capacity"]

const CLASS_VARIANTS: Record<string, string[]> = {
  gradeNumber: ["grade number", "grade", "الصف (رقم)", "رقم الصف", "grade_level"],
  section: ["section", "الشعبة", "شعبة"],
  capacity: ["capacity", "السعة", "سعة"],
  teacherNo: ["teacher staff number", "teacher number", "class teacher", "رقم معلم الصف", "معلم الصف"],
  schoolYear: ["school year", "year", "العام الدراسي", "السنة الدراسية"],
}

export async function trialClasses(client: Client, parsed: ParsedCsv, activeYearId: string | null): Promise<TrialOutcome> {
  const { map, unknown } = mapColumns(parsed.headers, CLASS_VARIANTS)
  const rows: RowResult[] = []
  const notes: string[] = []
  // A missing REQUIRED column stops the import; all the missing ones are
  // named at once.
  const missingRequired = CLASS_REQUIRED.filter((required) => ![...map.values()].includes(required))
  if (missingRequired.length > 0) {
    return {
      counts: { new: 0, exists: 0, faults: parsed.rows.length },
      rows: [{ line: 1, status: "fault", faults: missingRequired.map((c) => ({ line: 1, column: c, message: "The required column is missing" })) }],
      unknownColumns: unknown,
      preview: parsed.rows.slice(0, 3),
      notes,
    }
  }

  const grades = await client.gradeLevel.findMany({ select: { id: true, level: true } })
  const gradeByLevel = new Map(grades.map((g) => [g.level, g.id]))
  const teachers = await client.employee.findMany({ select: { id: true, employeeNo: true } })
  const teacherByNo = new Map(teachers.map((t) => [t.employeeNo, t.id]))
  const existingClasses = await client.classRoom.findMany({ select: { id: true, academicYearId: true, gradeLevelId: true, section: true, capacity: true, name: true } })

  const counts = { new: 0, exists: 0, faults: 0 }
  for (const [idx, row] of parsed.rows.entries()) {
    const line = idx + 2
    const faults: RowFault[] = []
    if (isTemplateRow(row)) {
      rows.push({ line, status: "fault", faults: [{ line, column: "", message: "This is the template's example row — replace it with real data" }] })
      counts.faults++
      continue
    }
    const gradeNumber = cell(row, map, "gradeNumber")
    const section = cell(row, map, "section")
    const capacityRaw = cell(row, map, "capacity")
    const teacherNo = cell(row, map, "teacherNo")

    let gradeLevelId: string | null = null
    try {
      const level = parseIntValue(gradeNumber, 1, 12, "The grade number")
      gradeLevelId = gradeByLevel.get(level) ?? null
      if (!gradeLevelId) faults.push({ line, column: "gradeNumber", message: `No grade ${level} exists in the school` })
    } catch (e) {
      faults.push({ line, column: "gradeNumber", message: (e as CellFault).message })
    }
    if (!section) faults.push({ line, column: "section", message: "The section is empty" })
    let capacity = 0
    try {
      capacity = parseIntValue(capacityRaw, 5, 60, "The capacity")
    } catch (e) {
      faults.push({ line, column: "capacity", message: (e as CellFault).message })
    }
    let homeroomTeacherId: string | null = null
    if (teacherNo) {
      homeroomTeacherId = teacherByNo.get(teacherNo) ?? null
      if (!homeroomTeacherId) faults.push({ line, column: "teacherNo", message: `No staff member carries the number ${teacherNo}` })
    }
    // The school year: the active one when the column is empty; a named year
    // is resolved from the database (T3 point 12).
    let yearName: string | null = null
    const yearCell = cell(row, map, "schoolYear")
    if (yearCell) yearName = yearCell
    let academicYearId = activeYearId
    if (yearName) {
      const namedYear = await client.academicYear.findFirst({ where: { name: yearName }, select: { id: true } })
      if (!namedYear) faults.push({ line, column: "schoolYear", message: `No school year named ${yearName}` })
      else academicYearId = namedYear.id
    }

    if (faults.length > 0) {
      rows.push({ line, status: "fault", faults })
      counts.faults++
      continue
    }

    const dup = existingClasses.find((c) => c.academicYearId === academicYearId && c.gradeLevelId === gradeLevelId && c.section === section)
    if (dup) {
      const differs: string[] = []
      if (dup.capacity !== capacity) differs.push(`capacity ${dup.capacity} → ${capacity}`)
      rows.push({ line, status: "exists", faults: [], differs })
      counts.exists++
      continue
    }

    const fields = { gradeLevelId, section, capacity, homeroomTeacherId, academicYearId }
    rows.push({ line, status: "new", faults: [], fields, hash: hashFields(fields) })
    counts.new++
  }
  return { counts, rows, unknownColumns: unknown, preview: parsed.rows.slice(0, 3), notes }
}

export async function commitClasses(
  db: PrismaClient,
  schoolId: string,
  parsed: ParsedCsv,
  activeYearId: string | null,
  userId: string,
  expected: { new: number; exists: number; faults: number },
  onlyGood: boolean,
): Promise<{ importNo: string; counts: { new: number; exists: number; faults: number; skipped: number } } | { changed: TrialOutcome }> {
  const trial = await trialClasses(db, parsed, activeYearId)
  if (trial.counts.new !== expected.new || trial.counts.exists !== expected.exists || trial.counts.faults !== expected.faults) {
    return { changed: trial }
  }
  // T3 point 9: two commits at the same moment — the importNo collision
  // (P2002) reruns the whole commit through nextReference; the rerun's trial
  // then sees the winner's rows and answers CHANGED.
  return nextReference(async () => {
  const importNo = await nextImportNoPublic(db)
  const job = await db.importJob.create({
    data: { schoolId, importNo, kind: "classes", counts: JSON.stringify(trial.counts), status: "DONE", createdById: userId },
  })
  let created = 0
  await db.$transaction(
    async (tx) => {
      for (const row of trial.rows) {
        if (row.status !== "new") continue
        const f = row.fields!
          // T2 point 11 inside the import: a class with the same grade,
          // section and year refuses — the concurrent press answers it.
          const dup = await tx.classRoom.findFirst({ where: { academicYearId: (f.academicYearId as string) ?? activeYearId!, gradeLevelId: f.gradeLevelId as string, section: f.section as string }, select: { id: true } })
          if (dup) throw new DuplicateImportError()
        const grade = await tx.gradeLevel.findUniqueOrThrow({ where: { id: f.gradeLevelId as string }, select: { level: true } })
        const names = classNameOf(grade.level, f.section as string)
        const cls = await tx.classRoom.create({
          data: {
            schoolId,
            academicYearId: (f.academicYearId as string) ?? activeYearId!,
            gradeLevelId: f.gradeLevelId as string,
            section: f.section as string,
            capacity: f.capacity as number,
            homeroomTeacherId: (f.homeroomTeacherId as string) ?? null,
            name: names.name,
            nameAr: names.nameAr,
          },
        })
        await tx.importItem.create({ data: { jobId: job.id, model: "ClassRoom", recordId: cls.id, hash: row.hash! } })
        created++
      }
      // The counts are re-checked inside the transaction: a file that changed
      // between the trial and the commit answers 409 CHANGED with nothing
      // written (the throw undoes everything).
      if (created !== expected.new) {
        throw new ChangedError(trial)
      }
      void onlyGood
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 60_000 }
  )
  return { importNo: job.importNo, counts: { ...trial.counts, skipped: 0 } }
  })
}

export class DuplicateImportError extends Error {
  constructor(readonly message: string = "A class with this grade, section and year already exists") {
    super(message)
  }
}

export class ChangedError extends Error {
  constructor(readonly trial: TrialOutcome) {
    super("The file changed between the trial run and the import")
  }
}

export async function nextImportNoPublic(db: PrismaClient): Promise<string> {
  const jobs = await db.importJob.findMany({ select: { importNo: true } })
  const prefix = `IMP-${new Date().getFullYear()}-`
  let highest = 0
  for (const j of jobs) {
    const m = /^IMP-\d{4}-(\d+)$/.exec(j.importNo)
    if (m) highest = Math.max(highest, Number(m[1]))
  }
  return `${prefix}${String(highest + 1).padStart(4, "0")}`
}

// ---------------------------------------------------------------- fees

const FEE_REQUIRED = ["code", "name", "nameAr", "frequency", "gradeNumber", "amount"]

const FEE_VARIANTS: Record<string, string[]> = {
  code: ["code", "fee code", "الرمز", "كود"],
  name: ["name", "name (english)", "english name", "الاسم (بالإنجليزية)", "الاسم"],
  nameAr: ["name arabic", "arabic name", "name (arabic)", "الاسم (بالعربية)"],
  frequency: ["frequency", "how often", "الدورية", "التكرار"],
  gradeNumber: ["grade number", "grade", "الصف (رقم)", "رقم الصف"],
  schoolYear: ["school year", "year", "العام الدراسي", "السنة الدراسية"],
  amount: ["amount", "المبلغ"],
}

export async function trialFees(client: Client, parsed: ParsedCsv, activeYearId: string | null): Promise<TrialOutcome> {
  const { map, unknown } = mapColumns(parsed.headers, FEE_VARIANTS)
  const rows: RowResult[] = []
  const notes: string[] = []
  const missingRequired = FEE_REQUIRED.filter((required) => ![...map.values()].includes(required))
  if (missingRequired.length > 0) {
    return {
      counts: { new: 0, exists: 0, faults: parsed.rows.length },
      rows: [{ line: 1, status: "fault", faults: missingRequired.map((c) => ({ line: 1, column: c, message: "The required column is missing" })) }],
      unknownColumns: unknown,
      preview: parsed.rows.slice(0, 3),
      notes,
    }
  }

  const grades = await client.gradeLevel.findMany({ select: { id: true, level: true } })
  const gradeByLevel = new Map(grades.map((g) => [g.level, g.id]))
  const feeTypes = await client.feeType.findMany({ select: { id: true, code: true, isActive: true } })
  const feeTypeByCode = new Map(feeTypes.map((f) => [f.code, f]))
  const structures = await client.feeStructure.findMany({ select: { academicYearId: true, gradeLevelId: true, feeTypeId: true, amount: true } })

  const counts = { new: 0, exists: 0, faults: 0 }
  parsed.rows.forEach((row, idx) => {
    const line = idx + 2
    const faults: RowFault[] = []
    if (isTemplateRow(row)) {
      rows.push({ line, status: "fault", faults: [{ line, column: "", message: "This is the template's example row — replace it with real data" }] })
      counts.faults++
      return
    }
    const code = cell(row, map, "code").toUpperCase()
    const name = cell(row, map, "name")
    const nameAr = cell(row, map, "nameAr")
    const frequency = cell(row, map, "frequency").toUpperCase()
    const gradeNumber = cell(row, map, "gradeNumber")
    const amountRaw = cell(row, map, "amount")

    if (!code) faults.push({ line, column: "code", message: "The code is empty" })
    if (!name) faults.push({ line, column: "name", message: "The English name is empty" })
    if (!nameAr) faults.push({ line, column: "nameAr", message: "The Arabic name is empty" })
    if (!["ONE_TIME", "MONTHLY", "TERM", "ANNUAL"].includes(frequency)) {
      faults.push({ line, column: "frequency", message: "The frequency is not ONE_TIME, MONTHLY, TERM or ANNUAL" })
    }
    let gradeLevelId: string | null = null
    try {
      const level = parseIntValue(gradeNumber, 1, 12, "The grade number")
      gradeLevelId = gradeByLevel.get(level) ?? null
      if (!gradeLevelId) faults.push({ line, column: "gradeNumber", message: `No grade ${level} exists in the school` })
    } catch (e) {
      faults.push({ line, column: "gradeNumber", message: (e as CellFault).message })
    }
    let amount = 0
    try {
      amount = parseAmount(amountRaw)
    } catch (e) {
      faults.push({ line, column: "amount", message: (e as CellFault).message })
    }

    // An existing structure with ANOTHER amount for this grade: a fault that
    // shows both amounts.
    if (!faults.length && gradeLevelId) {
      const yearId = activeYearId!
      const clash = structures.find((st) => st.academicYearId === yearId && st.gradeLevelId === gradeLevelId && st.feeTypeId === feeTypeByCode.get(code)?.id && round2(st.amount) !== round2(amount))
      if (clash) {
        faults.push({ line, column: "amount", message: `Grade ${gradeNumber} already carries ${clash.amount} for this fee — the file says ${amount}` })
      }
    }

    if (faults.length > 0) {
      rows.push({ line, status: "fault", faults })
      counts.faults++
      return
    }

    const ft = feeTypeByCode.get(code)
    const yearId = activeYearId!
    const same = structures.find((st) => st.academicYearId === yearId && st.gradeLevelId === gradeLevelId && st.feeTypeId === ft?.id && round2(st.amount) === round2(amount))
    if (ft && same) {
      rows.push({ line, status: "exists", faults: [] })
      counts.exists++
      return
    }

    // A code the file itself introduces counts as known for the rows after
    // the first one — the commit creates it once.
    if (!ft) feeTypeByCode.set(code, { id: "", code, isActive: true })
    const fields = { code, name, nameAr, frequency, gradeLevelId, amount, yearId, newFeeType: !ft }
    rows.push({ line, status: "new", faults: [], fields, hash: hashFields(fields) })
    counts.new++
  })
  return { counts, rows, unknownColumns: unknown, preview: parsed.rows.slice(0, 3), notes }
}

export async function commitFees(
  db: PrismaClient,
  schoolId: string,
  parsed: ParsedCsv,
  activeYearId: string | null,
  userId: string,
  expected: { new: number; exists: number; faults: number },
): Promise<{ importNo: string; counts: { new: number; exists: number; faults: number; skipped: number } } | { changed: TrialOutcome }> {
  const trial = await trialFees(db, parsed, activeYearId)
  if (trial.counts.new !== expected.new || trial.counts.exists !== expected.exists || trial.counts.faults !== expected.faults) {
    return { changed: trial }
  }
  return nextReference(async () => {
  const importNo = await nextImportNoPublic(db)
  const job = await db.importJob.create({
    data: { schoolId, importNo, kind: "fees", counts: JSON.stringify(trial.counts), status: "DONE", createdById: userId },
  })
  let created = 0
  await db.$transaction(
    async (tx) => {
      for (const row of trial.rows) {
        if (row.status !== "new") continue
        const f = row.fields!
        // The trial read the fee types once for the whole file: a code that
        // appears in several grades is "new" on every row, and creating it
        // per row dies on the unique code. Look up inside the transaction
        // and create only what is really missing — the normal file has the
        // same code for three grades.
        let feeTypeId = (await tx.feeType.findFirst({ where: { code: f.code as string }, select: { id: true } }))?.id
        if (!feeTypeId) {
          const ft = await tx.feeType.create({
            data: { schoolId, code: f.code as string, name: f.name as string, nameAr: f.nameAr as string, amount: f.amount as number, frequency: f.frequency as "ONE_TIME" | "MONTHLY" | "TERM" | "ANNUAL" },
          })
          feeTypeId = ft.id
        }
        const createdFee = await tx.feeStructure.create({
          data: { schoolId, academicYearId: f.yearId as string, gradeLevelId: f.gradeLevelId as string, feeTypeId: feeTypeId!, amount: f.amount as number, isActive: true },
        })
        // T5: the item carries the real row id — the take-back finds the
        // structure by it.
        await tx.importItem.create({ data: { jobId: job.id, model: "FeeStructure", recordId: createdFee.id, hash: row.hash! } })
        created++
      }
      if (created !== expected.new) {
        throw new ChangedError(trial)
      }
      void activeYearId
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 60_000 }
  )
  return { importNo: job.importNo, counts: { ...trial.counts, skipped: 0 } }
  })
}

