// T3: classes and fees. Nothing that exists is ever changed: a row that is
// there already is named with what differs.
import { classNameOf } from "@/lib/class-name"
import { round2 } from "@/lib/finance-extras"
import { add, closeTrial, openTrial, squash, type Client, type Made, type Trial, type Tx } from "./core"
import type { ParsedCsv } from "./reader"
import { parseAmount, parseFrequency, parseIntValue } from "./values"

type Year = { id: string; name: string; nameAr: string }

/** The year of a row: the active one when the cell is empty. */
function yearOf(row: { text: (k: string) => string; fault: (c: string, code: "NO_YEAR", p: { value: string }) => void }, years: Year[], activeYearId: string): string | null {
  const named = row.text("schoolYear")
  if (!named) return activeYearId
  const found = years.find((y) => squash(y.name) === squash(named) || squash(y.nameAr) === squash(named))
  if (!found) row.fault("schoolYear", "NO_YEAR", { value: named })
  return found?.id ?? null
}

// ---------------------------------------------------------------- classes

const CLASS_COLUMNS: Record<string, string[]> = {
  gradeNumber: ["grade number", "grade", "grade level", "الصف (رقم)", "رقم الصف", "الصف"],
  section: ["section", "الشعبة", "شعبة"],
  capacity: ["capacity", "seats", "السعة", "سعة", "عدد المقاعد"],
  teacherNo: ["teacher staff number", "teacher number", "class teacher", "رقم معلم الصف", "معلم الصف"],
  schoolYear: ["school year", "year", "العام الدراسي", "السنة الدراسية"],
}

export interface NewClass {
  academicYearId: string
  gradeLevelId: string
  level: number
  section: string
  capacity: number
  homeroomTeacherId: string | null
}

export async function trialClasses(client: Client, parsed: ParsedCsv, activeYearId: string): Promise<Trial<NewClass>> {
  const { trial, rows } = openTrial<NewClass>(parsed, CLASS_COLUMNS, ["gradeNumber", "section", "capacity"])
  if (rows.length === 0) return closeTrial(trial)
  const grades = new Map((await client.gradeLevel.findMany({ select: { id: true, level: true } })).map((g) => [g.level, g.id]))
  const staff = await client.employee.findMany({ select: { id: true, employeeNo: true } })
  const years = await client.academicYear.findMany({ select: { id: true, name: true, nameAr: true } })
  const keyOf = (c: { academicYearId: string; gradeLevelId: string; section: string | null }) => `${c.academicYearId}|${c.gradeLevelId}|${squash(c.section)}`
  const there = new Map(
    (await client.classRoom.findMany({ select: { academicYearId: true, gradeLevelId: true, section: true, capacity: true, homeroomTeacher: { select: { employeeNo: true } } } })).map((c) => [keyOf(c), c]),
  )
  const inFile = new Map<string, number>()

  for (const { line, row } of rows) {
    const level = row.value("gradeNumber", (v) => parseIntValue(v, 1, 12))
    const gradeLevelId = level === null ? null : (grades.get(level) ?? null)
    if (level !== null && !gradeLevelId) row.fault("gradeNumber", "NO_GRADE", { value: level })
    const section = row.required("section", 5)
    const capacity = row.value("capacity", (v) => parseIntValue(v, 5, 60))
    const teacherNo = row.text("teacherNo")
    const teacher = teacherNo ? staff.find((t) => squash(t.employeeNo) === squash(teacherNo)) : undefined
    if (teacherNo && !teacher) row.fault("teacherNo", "NO_STAFF_NUMBER", { value: teacherNo })
    const academicYearId = yearOf(row, years, activeYearId)
    if (row.faults.length > 0 || level === null || !gradeLevelId || !academicYearId || capacity === null) {
      add(trial, row.result("fault"))
      continue
    }
    const key = keyOf({ academicYearId, gradeLevelId, section })
    const earlier = inFile.get(key)
    if (earlier) {
      row.fault("section", "TWICE", { line: earlier })
      add(trial, row.result("fault"))
      continue
    }
    inFile.set(key, line)
    const same = there.get(key)
    if (same) {
      row.compare("capacity", same.capacity, capacity)
      row.compare("teacherNo", same.homeroomTeacher?.employeeNo, teacherNo)
      add(trial, row.result("exists"))
      continue
    }
    add(trial, row.result("new"), { academicYearId, gradeLevelId, level, section, capacity, homeroomTeacherId: teacher?.id ?? null })
  }
  return closeTrial(trial)
}

export async function writeClasses(tx: Tx, schoolId: string, plan: { data: NewClass }[]): Promise<Made[]> {
  const made: Made[] = []
  for (const { data } of plan) {
    const { level, ...fields } = data
    const cls = await tx.classRoom.create({ data: { schoolId, ...fields, ...classNameOf(level, data.section) } })
    made.push({ model: "ClassRoom", recordId: cls.id })
  }
  return made
}

// ---------------------------------------------------------------- fees

const FEE_COLUMNS: Record<string, string[]> = {
  code: ["code", "fee code", "الرمز", "كود", "رمز الرسم"],
  name: ["name", "name (english)", "english name", "الاسم (بالإنجليزية)", "الاسم بالإنجليزية", "الاسم"],
  nameAr: ["name arabic", "arabic name", "name (arabic)", "الاسم (بالعربية)", "الاسم بالعربية"],
  frequency: ["frequency", "how often", "الدورية", "التكرار"],
  gradeNumber: ["grade number", "grade", "الصف (رقم)", "رقم الصف", "الصف"],
  schoolYear: ["school year", "year", "العام الدراسي", "السنة الدراسية"],
  amount: ["amount", "المبلغ"],
}

export interface NewFee {
  code: string
  name: string
  nameAr: string
  frequency: string
  academicYearId: string
  gradeLevelId: string
  amount: number
}

export async function trialFees(client: Client, parsed: ParsedCsv, activeYearId: string): Promise<Trial<NewFee>> {
  const { trial, rows } = openTrial<NewFee>(parsed, FEE_COLUMNS, ["code", "name", "nameAr", "frequency", "gradeNumber", "amount"])
  if (rows.length === 0) return closeTrial(trial)
  const grades = new Map((await client.gradeLevel.findMany({ select: { id: true, level: true } })).map((g) => [g.level, g.id]))
  const years = await client.academicYear.findMany({ select: { id: true, name: true, nameAr: true } })
  const types = new Map((await client.feeType.findMany()).map((f) => [f.code.toUpperCase(), f]))
  const keyOf = (s: { academicYearId: string; gradeLevelId: string }, code: string) => `${s.academicYearId}|${s.gradeLevelId}|${code}`
  const there = new Map(
    (await client.feeStructure.findMany({ select: { academicYearId: true, gradeLevelId: true, amount: true, feeType: { select: { code: true } } } })).map((s) => [keyOf(s, s.feeType.code.toUpperCase()), s.amount]),
  )
  const inFile = new Map<string, number>()
  const newTypes = new Map<string, { line: number; name: string; nameAr: string; frequency: string }>()

  for (const { line, row } of rows) {
    const code = row.required("code", 20).toUpperCase()
    const name = row.required("name", 120)
    const nameAr = row.required("nameAr", 120)
    const frequency = row.value("frequency", parseFrequency)
    const level = row.value("gradeNumber", (v) => parseIntValue(v, 1, 12))
    const gradeLevelId = level === null ? null : (grades.get(level) ?? null)
    if (level !== null && !gradeLevelId) row.fault("gradeNumber", "NO_GRADE", { value: level })
    const academicYearId = yearOf(row, years, activeYearId)
    const amount = row.value("amount", (v) => parseAmount(v))

    const type = types.get(code)
    const first = newTypes.get(code)
    if (type) {
      // The fee that is there keeps its name and frequency: say what differs.
      row.compare("name", type.name, name)
      row.compare("nameAr", type.nameAr, nameAr)
      row.compare("frequency", type.frequency, frequency)
    } else if (first && (squash(first.name) !== squash(name) || squash(first.nameAr) !== squash(nameAr) || first.frequency !== frequency)) {
      row.fault("code", "OTHER_FEE_IN_FILE", { line: first.line })
    }
    if (academicYearId && gradeLevelId && amount !== null && code) {
      const key = keyOf({ academicYearId, gradeLevelId }, code)
      const old = there.get(key)
      const earlier = inFile.get(key)
      if (earlier) row.fault("code", "TWICE", { line: earlier })
      else if (old !== undefined && round2(old) !== amount) row.fault("amount", "OTHER_AMOUNT", { old, new: amount })
      if (row.faults.length === 0) inFile.set(key, line)
      if (row.faults.length === 0 && old !== undefined) {
        add(trial, row.result("exists"))
        continue
      }
    }
    if (row.faults.length > 0 || !frequency || !gradeLevelId || !academicYearId || amount === null) {
      add(trial, row.result("fault"))
      continue
    }
    if (!type && !first) newTypes.set(code, { line, name, nameAr, frequency })
    add(trial, row.result("new"), { code, name, nameAr, frequency, academicYearId, gradeLevelId, amount })
  }
  return closeTrial(trial)
}

export async function writeFees(tx: Tx, schoolId: string, plan: { data: NewFee }[]): Promise<Made[]> {
  const made: Made[] = []
  const ids = new Map((await tx.feeType.findMany({ select: { id: true, code: true } })).map((f) => [f.code.toUpperCase(), f.id]))
  for (const { data } of plan) {
    let feeTypeId = ids.get(data.code)
    if (!feeTypeId) {
      const type = await tx.feeType.create({ data: { schoolId, code: data.code, name: data.name, nameAr: data.nameAr, amount: data.amount, frequency: data.frequency } })
      feeTypeId = type.id
      ids.set(data.code, type.id)
      made.push({ model: "FeeType", recordId: type.id })
    }
    const amount = await tx.feeStructure.create({ data: { schoolId, academicYearId: data.academicYearId, gradeLevelId: data.gradeLevelId, feeTypeId, amount: data.amount, isActive: true } })
    made.push({ model: "FeeStructure", recordId: amount.id })
  }
  return made
}
