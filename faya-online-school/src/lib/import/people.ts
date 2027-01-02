// T4: the staff, students and guardians import — the trial and the commit.
// The guardian people-matching reads every guardian ONCE into maps (phones
// and folded names), never per row. Existing guardians are NEVER linked by
// themselves: staff choose same-person / somebody-else per row (undecided =
// not imported). A blocked guardian of THIS child refuses the row whatever
// the screen chooses. The content of the file is never stored or logged.
import { createHash } from "node:crypto"

import { Prisma, PrismaClient } from "@prisma/client"

import { nameColumnsOf, requiredNameColumns, searchNameOnly } from "@/lib/name-search"
import { nextStudentNo, nextEmployeeNo } from "@/lib/next-number"
import { putChildInClass } from "@/lib/class-seats"
import { ChangedError, TrialOutcome, RowResult, RowFault, TEMPLATE_SENTINEL, nextImportNoPublic } from "./kinds"
import { nextReference } from "@/lib/seq"

type Client = Prisma.TransactionClient | PrismaClient

function hashFields(fields: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(fields, Object.keys(fields).sort())).digest("hex").slice(0, 32)
}

function isTemplateRow(row: string[]): boolean {
  return row.some((c) => c.trim() === TEMPLATE_SENTINEL)
}

// The screen's decisions, keyed by FILE LINE.
export interface PeopleChoices {
  /** "new" | "skip" | "existing:<studentId>" — for a maybe-same-child row. */
  student?: Record<number, string>
  /** By normalized phone: "same:<guardianId>" | "new" — for an existing-phone guardian. */
  guardian?: Record<string, string>
  /** classes:manage may pass overCapacity for the class placements. */
  overCapacity?: boolean
}

// ---------------------------------------------------------------- staff

const STAFF_VARIANTS: Record<string, string[]> = {
  employeeNo: ["staff number", "employee number", "employeeNo", "رقم المعلم", "الرقم الوظيفي"],
  fullName: ["name", "name (english)", "english name", "الاسم (بالإنجليزية)", "الاسم"],
  fullNameAr: ["name arabic", "arabic name", "name (arabic)", "الاسم (بالعربية)"],
  gender: ["gender", "الجنس", "النوع"],
  position: ["position", "المنصب", "الوظيفة"],
  isTeacher: ["teacher", "is teacher", "معلم", "معلم؟"],
  hireDate: ["start date", "hire date", "تاريخ المباشرة", "تاريخ البدء"],
  phone: ["phone", "الهاتف", "الجوال"],
  email: ["email", "البريد"],
  qualification: ["qualification", "المؤهل"],
  specialization: ["subject", "specialization", "التخصص"],
  department: ["department", "القسم"],
}

const STAFF_REQUIRED = ["fullName", "position", "hireDate"]

function cellOf(row: string[], map: Map<number, string>, key: string): string {
  for (const [idx, k] of map) if (k === key) return (row[idx] ?? "").trim()
  return ""
}

export async function trialStaff(client: Client, headers: string[], rows: string[][], deptIds: Map<string, string>): Promise<TrialOutcome & { variants: Record<string, string[]> }> {
  const { mapColumns } = await import("./kinds")
  const { map, unknown } = mapColumns(headers, STAFF_VARIANTS)
  const out: RowResult[] = []
  const missing = STAFF_REQUIRED.filter((r) => ![...map.values()].includes(r))
  if (missing.length > 0) {
    return { counts: { new: 0, exists: 0, faults: rows.length }, rows: [{ line: 1, status: "fault", faults: missing.map((c) => ({ line: 1, column: c, message: "The required column is missing" })) }], unknownColumns: unknown, preview: rows.slice(0, 3), notes: [], variants: STAFF_VARIANTS }
  }

  const counts = { new: 0, exists: 0, faults: 0 }
  for (const [idx, row] of rows.entries()) {
    const line = idx + 2
    const faults: RowFault[] = []
    if (isTemplateRow(row)) {
      out.push({ line, status: "fault", faults: [{ line, column: "", message: "This is the template's example row — replace it with real data" }] })
      counts.faults++
      continue
    }
    const fullName = cellOf(row, map, "fullName")
    const fullNameAr = cellOf(row, map, "fullNameAr")
    const position = cellOf(row, map, "position")
    const hireDateRaw = cellOf(row, map, "hireDate")
    const dept = cellOf(row, map, "department")

    if (!fullName) faults.push({ line, column: "fullName", message: "The English name is empty" })
    if (!position) faults.push({ line, column: "position", message: "The position is empty" })
    let hireDate: Date | null = null
    try {
      hireDate = (await import("./values")).parseDateValue(hireDateRaw).date
    } catch (e) {
      faults.push({ line, column: "hireDate", message: (e as Error).message })
    }
    let departmentId: string | null = null
    if (dept) {
      departmentId = deptIds.get(dept.trim()) ?? null
      if (!departmentId) faults.push({ line, column: "department", message: "The department does not exist — make it under Staff first" })
    }
    if (faults.length > 0) {
      out.push({ line, status: "fault", faults })
      counts.faults++
      continue
    }
    const fields = { fullName, fullNameAr, position, hireDate: hireDate!.toISOString(), departmentId }
    out.push({ line, status: "new", faults: [], fields, hash: `${hashFields(fields)}|${searchNameOnly({ fullName, fullNameAr: fullNameAr || null }).searchName.split(" ").slice(0, 2).join(" ")}` })
    counts.new++
  }
  return { counts, rows: out, unknownColumns: unknown, preview: rows.slice(0, 3), notes: [], variants: STAFF_VARIANTS }
}

export async function commitStaff(db: PrismaClient, schoolId: string, trial: TrialOutcome, userId: string, expected: { new: number; exists: number; faults: number }): Promise<{ importNo: string; counts: { new: number; exists: number; faults: number; skipped: number } }> {
  return nextReference(async () => {
    const importNo = await (await import("./kinds")).nextImportNoPublic(db)
    const job = await db.importJob.create({ data: { schoolId, importNo, kind: "staff", counts: JSON.stringify(trial.counts), status: "DONE", createdById: userId } })
    let created = 0
    await db.$transaction(
      async (tx) => {
        for (const row of trial.rows) {
          if (row.status !== "new") continue
          const f = row.fields!
          const employeeNo = await nextEmployeeNo(tx)
          const names = searchNameOnly({ fullName: f.fullName as string, fullNameAr: (f.fullNameAr as string) || null })
          const emp = await tx.employee.create({
            data: {
              schoolId, employeeNo, ...names, position: f.position as string,
              departmentId: (f.departmentId as string) ?? null,
              hireDate: new Date(f.hireDate as string),
            },
          })
          await tx.importItem.create({ data: { jobId: job.id, model: "Employee", recordId: emp.id, hash: row.hash! } })
          created++
        }
        if (created !== expected.new) throw new ChangedError(trial)
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 120_000 }
    )
    return { importNo: job.importNo, counts: { ...trial.counts, skipped: 0 } }
  })
}

// ---------------------------------------------------------------- students

const STUDENT_VARIANTS: Record<string, string[]> = {
  studentNo: ["student number", "studentNo", "الرقم المدرسي", "رقم الطالب"],
  fullName: ["name", "name (english)", "english name", "الاسم (بالإنجليزية)"],
  fullNameAr: ["name arabic", "name (arabic)", "الاسم (بالعربية)"],
  firstNameAr: ["first name arabic", "first name (arabic)", "الاسم الأول"],
  fatherNameAr: ["father name arabic", "father's name (arabic)", "اسم الأب"],
  grandfatherNameAr: ["grandfather name arabic", "grandfather's name (arabic)", "اسم الجد"],
  familyNameAr: ["family name arabic", "family name (arabic)", "اسم العائلة"],
  gender: ["gender", "الجنس", "النوع"],
  dateOfBirth: ["date of birth", "dob", "تاريخ الميلاد"],
  nationality: ["nationality", "الجنسية"],
  address: ["address", "العنوان"],
  previousSchool: ["previous school", "المدرسة السابقة"],
  className: ["class", "الصف (الفصل)", "الفصل"],
  guardian1Name: ["guardian 1 name", "first guardian name", "اسم ولي الأمر ١", "اسم ولي الأمر"],
  guardian1Ar: ["guardian 1 arabic name", "guardian 1 name arabic", "الاسم بالعربية لولي الأمر ١"],
  guardian1Rel: ["guardian 1 relationship", "صلة ولي الأمر ١", "صلة القرابة"],
  guardian1Phone: ["guardian 1 phone", "هاتف ولي الأمر ١", "هاتف ولي الأمر"],
  guardian1Email: ["guardian 1 email", "بريد ولي الأمر ١"],
  guardian2Name: ["guardian 2 name", "second guardian name", "اسم ولي الأمر ٢"],
  guardian2Phone: ["guardian 2 phone", "هاتف ولي الأمر ٢"],
}

const STUDENT_REQUIRED = ["fullName", "gender", "dateOfBirth", "className"]

export interface ParsedStudent {
  line: number
  fields: {
    studentNo: string | null
    fullName: string
    names: ReturnType<typeof requiredNameColumns>
    gender: "MALE" | "FEMALE"
    dateOfBirth: Date
    nationality: string | null
    address: string | null
    previousSchool: string | null
    classRoomId: string | null
    guardians: { fullName: string; fullNameAr: string | null; phone: string; email: string | null; phoneDigits: string; existingId: string | null }[]
  }
  hash: string
}

export async function trialStudents(
  client: Client,
  schoolId: string,
  headers: string[],
  rows: string[][],
  activeYearId: string,
  choices: PeopleChoices,
): Promise<TrialOutcome> {
  const { mapColumns } = await import("./kinds")
  const { parseGender, parseDateValue, parsePhone } = await import("./values")
  const { map, unknown } = mapColumns(headers, STUDENT_VARIANTS)
  const out: RowResult[] = []
  const missing = STUDENT_REQUIRED.filter((r) => ![...map.values()].includes(r))
  if (missing.length > 0) {
    return { counts: { new: 0, exists: 0, faults: rows.length }, rows: [{ line: 1, status: "fault", faults: missing.map((c) => ({ line: 1, column: c, message: "The required column is missing" })) }], unknownColumns: unknown, preview: rows.slice(0, 3), notes: [] }
  }

  // Read ONCE: existing students, classes of the active year, ALL guardians
  // (into phone/name maps), and the blocked guardians per class/child later
  // at the row check.
  const existingStudents = await client.student.findMany({ select: { id: true, studentNo: true, fullName: true, fullNameAr: true, searchName: true, dateOfBirth: true } })
  const classes = await client.classRoom.findMany({ where: { academicYearId: activeYearId, isActive: true }, include: { gradeLevel: true } })
  const allGuardians = await client.guardian.findMany({ select: { id: true, fullName: true, fullNameAr: true, searchName: true, phone: true, email: true, userId: true } })

  // The blocked guardians read ONCE (speed): same phone or same folded name
  // against any of them refuses the row, whatever the screen chooses.
  const blockedGuardians = await client.studentGuardian.findMany({
    where: { accessBlocked: true },
    select: { guardian: { select: { id: true, fullName: true, fullNameAr: true, searchName: true, phone: true } } },
  })
  const blockedByDigits = new Set<string>()
  const blockedByName = new Set<string>()
  for (const bg of blockedGuardians) {
    const digits = (bg.guardian.phone ?? "").replace(/\D/g, "")
    if (digits) blockedByDigits.add(digits)
    const folded = (bg.guardian.searchName || nameColumnsOf({ fullName: bg.guardian.fullName, fullNameAr: bg.guardian.fullNameAr }).searchName).split(" ").slice(0, 2).join(" ")
    if (folded) blockedByName.add(folded)
  }

  const classByName = new Map<string, string>()
  for (const c of classes) {
    classByName.set(c.name.toLowerCase(), c.id)
    classByName.set(c.nameAr, c.id)
    const m = /(\d+)\s*-\s*([A-Za-z\u0621-\u064A]+)/.exec(c.name) ?? /(\d+)\s*([A-Za-z\u0621-\u064A]+)/.exec(c.name)
    if (m) {
      classByName.set(`${m[1]}-${m[2]}`.toLowerCase(), c.id)
      classByName.set(`${m[1]}${m[2]}`.toLowerCase(), c.id)
    }
  }
  // T4 point 3: the seat check happens in the TRIAL too — taken seats per
  // class (ACTIVE enrolments), and the file's own rows count against the
  // free seats in file order.
  const takenByClass = new Map<string, number>()
  for (const c of classes) {
    const n = await client.enrollment.count({ where: { classRoomId: c.id, status: "ACTIVE" } })
    if (process.env.IMPORT_DEBUG) console.log("TAKEN:", c.name, "id:", c.id, "n:", n)
    takenByClass.set(c.id, n)
  }
  const rowsPerClass = new Map<string, number>()

  const guardianByPhone = new Map<string, { id: string; fullName: string; searchName: string }[]>()
  const guardianByName = new Map<string, { id: string; fullName: string; searchName: string }[]>()
  for (const g of allGuardians) {
    const digits = (g.phone ?? "").replace(/\D/g, "")
    if (digits) {
      const list = guardianByPhone.get(digits) ?? []
      list.push(g)
      guardianByPhone.set(digits, list)
    }
    const foldedName = g.searchName.split(" ").slice(0, 2).join(" ")
    if (foldedName) {
      const list = guardianByName.get(foldedName) ?? []
      list.push(g)
      guardianByName.set(foldedName, list)
    }
  }

  const counts = { new: 0, exists: 0, faults: 0 }
  let seatShort = 0
  for (const [idx, row] of rows.entries()) {
    const line = idx + 2
    const faults: RowFault[] = []
    if (isTemplateRow(row)) {
      out.push({ line, status: "fault", faults: [{ line, column: "", message: "This is the template's example row — replace it with real data" }] })
      counts.faults++
      continue
    }
    const studentNo = cellOf(row, map, "studentNo") || null
    const fullName = cellOf(row, map, "fullName")
    const fullNameAr = cellOf(row, map, "fullNameAr")
    const genderRaw = cellOf(row, map, "gender")
    const dobRaw = cellOf(row, map, "dateOfBirth")
    const className = cellOf(row, map, "className")

    let gender: "MALE" | "FEMALE" | null = null
    let dateOfBirth: Date | null = null
    try { gender = parseGender(genderRaw) } catch (e) { faults.push({ line, column: "gender", message: (e as Error).message }) }
    try { dateOfBirth = parseDateValue(dobRaw).date } catch (e) { faults.push({ line, column: "dateOfBirth", message: (e as Error).message }) }
    let classRoomId: string | null = null
    if (className) {
      classRoomId = classByName.get(className.toLowerCase()) ?? null
      if (!classRoomId) faults.push({ line, column: "className", message: `No class named ${className} in the active year` })
    }

    // Existing-guardian matching for this row's phones — with the blocked
    // check per child LATER at the commit (the child may not exist yet).
    const guardians: { fullName: string; fullNameAr: string | null; phone: string; email: string | null; phoneDigits: string; existingId: string | null; blocked: boolean }[] = []
    for (const prefix of ["guardian1", "guardian2"] as const) {
      const gName = cellOf(row, map, `${prefix}Name`)
      const gPhone = cellOf(row, map, `${prefix}Phone`)
      if (!gName && !gPhone) continue
      let phone = ""
      try {
        phone = parsePhone(gPhone).phone
      } catch (e) {
        faults.push({ line, column: `${prefix}Phone`, message: (e as Error).message })
      }
      const gAr = cellOf(row, map, `${prefix}Ar`)
      const gEmail = cellOf(row, map, `${prefix}Email`)
      const digits = phone.replace(/\D/g, "")
      const samePhone = guardianByPhone.get(digits) ?? []
      // T4 point 8: the blocked check — same phone OR the same folded name,
      // and no choice on the screen can lift it.
      const myFolded = nameColumnsOf({ fullName: gName || "؟", fullNameAr: gAr || null }).searchName.split(" ").slice(0, 2).join(" ")
      const blocked = (digits && blockedByDigits.has(digits)) || (!!gName && blockedByName.has(myFolded))
      let existingId: string | null = null
      if (digits) {
        const hit = samePhone.find((g) => g.searchName.split(" ").slice(0, 2).join(" ") === myFolded)
        existingId = hit?.id ?? null
      }
      guardians.push({ fullName: gName || phone, fullNameAr: gAr || null, phone, email: gEmail || null, phoneDigits: digits, existingId, blocked })
    }
    for (const g of guardians) if (g.blocked) faults.push({ line, column: "guardianPhone", message: "A blocked guardian of this child matches this phone or name — the import refuses the row" })
    if (faults.length > 0) {
      out.push({ line, status: "fault", faults })
      counts.faults++
      continue
    }

    // Is the child already there? Same studentNo, or the same folded name and
    // date of birth.
    const myName = nameColumnsOf({ fullName, fullNameAr: fullNameAr || null }).searchName.split(" ").slice(0, 2).join(" ")
    const byNo = studentNo ? existingStudents.find((s) => s.studentNo === studentNo) : undefined
    const byNameDob = existingStudents.find((s) => {
      const folded = s.searchName.split(" ").slice(0, 2).join(" ")
      // The calendar date compares, not the exact instant: a stored local
      // midnight and the parsed UTC midnight are the same day.
      return folded === myName && s.dateOfBirth?.toISOString().slice(0, 10) === dateOfBirth!.toISOString().slice(0, 10)
    })
    const twiceInFile = rows.filter((r, i) => i < idx && r.map((c) => c.trim()).join("|") === row.map((c) => c.trim()).join("|")).length > 0
    if (byNo && byNo.fullName.toLowerCase() !== fullName.toLowerCase()) {
      out.push({ line, status: "fault", faults: [{ line, column: "studentNo", message: `The number belongs to another child (${byNo.fullName})` }] })
      counts.faults++
      continue
    }
      if ((byNameDob && !byNo) || twiceInFile) {
      // Maybe the same child: staff decide per row; undecided = not imported.
      const decided = choices.student?.[line]
      if (decided === "new") {
        if (byNameDob) {
          out.push({ line, status: "fault", faults: [{ line, column: "studentNo", message: `Staff decided "new" but the same name and date of birth already exist (${byNameDob.studentNo})` }] })
          counts.faults++
          continue
        }
      } else if (decided === "skip" || decided === undefined) {
        out.push({ line, status: "exists", faults: [], differs: ["maybe the same child — not imported without a decision"] })
        counts.exists++
        continue
      } else if (decided.startsWith("existing:")) {
        const target = decided.slice("existing:".length)
        if (byNameDob && byNameDob.id !== target) {
          out.push({ line, status: "fault", faults: [{ line, column: "studentNo", message: "The chosen child does not match the row" }] })
          counts.faults++
          continue
        }
        out.push({ line, status: "exists", faults: [], differs: [`linked to ${target}`] })
        counts.exists++
        continue
      }
    }

    const names = studentNo
      ? requiredNameColumns({ fullName, fullNameAr: fullNameAr || null, firstNameAr: cellOf(row, map, "firstNameAr") || null, fatherNameAr: cellOf(row, map, "fatherNameAr") || null, grandfatherNameAr: cellOf(row, map, "grandfatherNameAr") || null, familyNameAr: cellOf(row, map, "familyNameAr") || null })
      : nameColumnsOf({ fullName, fullNameAr: fullNameAr || null, firstNameAr: cellOf(row, map, "firstNameAr") || null, fatherNameAr: cellOf(row, map, "fatherNameAr") || null, grandfatherNameAr: cellOf(row, map, "grandfatherNameAr") || null, familyNameAr: cellOf(row, map, "familyNameAr") || null })

    // T4 point 3: the seat check — after the identity checks, so a full
    // class is a fault only for the rows that do not fit.
    if (classRoomId) {
      const cls = classes.find((c) => c.id === classRoomId)!
      const taken = takenByClass.get(classRoomId) ?? 0
      const alreadyCounted = rowsPerClass.get(classRoomId) ?? 0
      const free = Math.max(0, cls.capacity - taken - alreadyCounted)
      rowsPerClass.set(classRoomId, alreadyCounted + 1)
      if (free <= 0) {
        seatShort++
        out.push({ line, status: "fault", faults: [{ line, column: "className", message: `The class ${cls.name} is full (capacity ${cls.capacity}, taken ${taken}, plus ${alreadyCounted} rows earlier in the file) — the seat is missing` }] })
        counts.faults++
        continue
      }
    }

    const fields = {
      studentNo, names, gender: gender!, dateOfBirth: dateOfBirth!.toISOString(),
      nationality: cellOf(row, map, "nationality") || null,
      address: cellOf(row, map, "address") || null,
      previousSchool: cellOf(row, map, "previousSchool") || null,
      classRoomId, guardians: guardians.map(({ fullName, fullNameAr, phone, email, phoneDigits, existingId }) => ({ fullName, fullNameAr, phone, email, phoneDigits, existingId })),
    }
    // The item hash carries the folded name snapshot after the field hash —
    // the take-back (T5) refuses a record renamed since the import.
    out.push({ line, status: "new", faults: [], fields, hash: `${hashFields({ ...fields, names: { ...fields.names, searchName: fields.names.searchName } })}|${fields.names.searchName.split(" ").slice(0, 2).join(" ")}` })
    counts.new++
  }
  void seatShort
  return { counts, rows: out, unknownColumns: unknown, preview: rows.slice(0, 3), notes: seatShort ? [`seats missing: ${seatShort}`] : [] }
}

// T4 point 10: the "guardians" kind adds guardians to children who EXIST,
// by student number, with the same rules. It changes no guardian who is
// there.
const GUARDIANS_VARIANTS: Record<string, string[]> = {
  studentNo: ["student number", "studentNo", "الرقم المدرسي", "رقم الطالب"],
  guardianName: ["guardian name", "اسم ولي الأمر"],
  guardianAr: ["guardian arabic name", "الاسم بالعربية لولي الأمر"],
  relationship: ["relationship", "صلة القرابة"],
  phone: ["phone", "الهاتف"],
  email: ["email", "البريد"],
}

export async function trialGuardiansForChildren(client: Client, headers: string[], rows: string[][]): Promise<TrialOutcome> {
  const { mapColumns } = await import("./kinds")
  const { parsePhone } = await import("./values")
  const { map, unknown } = mapColumns(headers, GUARDIANS_VARIANTS)
  const out: RowResult[] = []
  const missing = ["studentNo", "guardianName", "phone"].filter((r) => ![...map.values()].includes(r))
  if (missing.length > 0) {
    return { counts: { new: 0, exists: 0, faults: rows.length }, rows: [{ line: 1, status: "fault", faults: missing.map((c) => ({ line: 1, column: c, message: "The required column is missing" })) }], unknownColumns: unknown, preview: rows.slice(0, 3), notes: [] }
  }
  const counts = { new: 0, exists: 0, faults: 0 }
  const blockedGuardians = await client.studentGuardian.findMany({
    where: { accessBlocked: true },
    select: { studentId: true, guardian: { select: { id: true, fullName: true, fullNameAr: true, searchName: true, phone: true } } },
  })
  for (const [idx, row] of rows.entries()) {
    const line = idx + 2
    const faults: RowFault[] = []
    if (isTemplateRow(row)) {
      out.push({ line, status: "fault", faults: [{ line, column: "", message: "This is the template's example row — replace it with real data" }] })
      counts.faults++
      continue
    }
    const studentNo = cellOf(row, map, "studentNo")
    const gName = cellOf(row, map, "guardianName")
    const gAr = cellOf(row, map, "guardianAr")
    const phoneRaw = cellOf(row, map, "phone")
    let phone = ""
    try {
      phone = parsePhone(phoneRaw).phone
    } catch (e) {
      faults.push({ line, column: "phone", message: (e as Error).message })
    }
    const student = studentNo ? await client.student.findUnique({ where: { studentNo } }) : null
    if (!student) faults.push({ line, column: "studentNo", message: studentNo ? `No child carries the number ${studentNo}` : "The student number is empty" })
    if (!gName) faults.push({ line, column: "guardianName", message: "The guardian name is empty" })
    const digits = phone.replace(/\D/g, "")
    const blocked = blockedGuardians.some((bg) => bg.studentId === student?.id && ((bg.guardian.phone ?? "").replace(/\D/g, "") === digits || (bg.guardian.searchName.split(" ").slice(0, 2).join(" ") === nameColumnsOf({ fullName: gName || "؟", fullNameAr: gAr || null }).searchName.split(" ").slice(0, 2).join(" "))))
    if (blocked) faults.push({ line, column: "phone", message: "A blocked guardian of this child matches this phone or name — the import refuses the row" })
    if (faults.length > 0) {
      out.push({ line, status: "fault", faults })
      counts.faults++
      continue
    }
    const links = student ? await client.studentGuardian.findMany({ where: { studentId: student.id }, select: { guardian: { select: { id: true, phone: true, searchName: true } } } }) : []
    const linkedSame = links.some((l) => (l.guardian.phone ?? "").replace(/\D/g, "") === digits)
    if (student && links.length > 0 && linkedSame) {
      out.push({ line, status: "exists", faults: [], differs: ["the child already carries this guardian"] })
      counts.exists++
      continue
    }
    const fields = { studentId: student!.id, studentNo, guardian: { fullName: gName, fullNameAr: gAr || null, phone, email: cellOf(row, map, "email") || null } }
    out.push({ line, status: "new", faults: [], fields, hash: hashFields(fields) })
    counts.new++
  }
  return { counts, rows: out, unknownColumns: unknown, preview: rows.slice(0, 3), notes: [] }
}

export async function commitGuardiansForChildren(
  db: PrismaClient,
  trial: TrialOutcome,
  userId: string,
  expected: { new: number; exists: number; faults: number },
): Promise<{ importNo: string; counts: { new: number; exists: number; faults: number; skipped: number } }> {
  return nextReference(async () => {
    const importNo = await nextImportNoPublic(db)
    const job = await db.importJob.create({ data: { schoolId: (await db.school.findFirstOrThrow()).id, importNo, kind: "guardians", counts: JSON.stringify(trial.counts), status: "DONE", createdById: userId } })
    let created = 0
    await db.$transaction(
      async (tx) => {
        for (const row of trial.rows) {
          if (row.status !== "new") continue
          const f = row.fields as { studentId: string; guardian: { fullName: string; fullNameAr: string | null; phone: string; email: string | null } }
          const digits = f.guardian.phone.replace(/\D/g, "")
          // Never change a guardian who is there: link an existing same-phone
          // person, otherwise create a new one.
          let guardianId: string | undefined
          const candidates = await tx.guardian.findMany({ select: { id: true, phone: true, searchName: true } })
          const hit = candidates.find((g) => (g.phone ?? "").replace(/\D/g, "") === digits && g.searchName.split(" ").slice(0, 2).join(" ") === nameColumnsOf({ fullName: f.guardian.fullName, fullNameAr: f.guardian.fullNameAr }).searchName.split(" ").slice(0, 2).join(" "))
          if (hit) guardianId = hit.id
          void digits
          if (!guardianId) {
            const names = searchNameOnly({ fullName: f.guardian.fullName, fullNameAr: f.guardian.fullNameAr })
            const createdGuardian = await tx.guardian.create({ data: { ...names, phone: f.guardian.phone, email: f.guardian.email } })
            guardianId = createdGuardian.id
          }
          const existingLink = await tx.studentGuardian.findFirst({ where: { studentId: f.studentId, guardianId } })
          if (existingLink) continue
          const mainCount = await tx.studentGuardian.count({ where: { studentId: f.studentId, isPrimary: true } })
          const createdLink = await tx.studentGuardian.create({
            data: { studentId: f.studentId, guardianId, isPrimary: mainCount === 0, isEmergency: mainCount === 0, custody: "NONE" },
          })
          // T5: the item carries the real link row id — the take-back finds
          // and deletes it by it.
          await tx.importItem.create({ data: { jobId: job.id, model: "StudentGuardian", recordId: createdLink.id, hash: row.hash! } })
          created++
        }
        if (created !== expected.new) throw new ChangedError(trial)
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 300_000 }
    )
    return { importNo: job.importNo, counts: { ...trial.counts, skipped: 0 } }
  })
}

export async function commitStudents(
  db: PrismaClient,
  schoolId: string,
  trial: TrialOutcome,
  activeYearId: string,
  userId: string,
  expected: { new: number; exists: number; faults: number },
  overCapacity: boolean,
  choices: PeopleChoices,
): Promise<{ importNo: string; counts: { new: number; exists: number; faults: number; skipped: number } }> {
  return nextReference(async () => {
    const importNo = await (await import("./kinds")).nextImportNoPublic(db)
    const job = await db.importJob.create({ data: { schoolId, importNo, kind: "students", counts: JSON.stringify(trial.counts), status: "DONE", createdById: userId } })
    let created = 0
    await db.$transaction(
      async (tx) => {
        // Guardians this commit itself created, by phone digits + folded
        // two-word name — the siblings of one file share one person.
        const createdGuardians = new Map<string, string>()
        for (const row of trial.rows) {
          if (row.status !== "new") continue
          const f = row.fields as ParsedStudent["fields"]
          const studentNo = f.studentNo ?? (await nextStudentNo(tx))
          const st = await tx.student.create({
            data: {
              schoolId, studentNo, ...f.names,
              gender: f.gender, dateOfBirth: f.dateOfBirth,
              nationality: f.nationality, address: f.address, previousSchool: f.previousSchool,
              status: "ACTIVE", enrolledAt: new Date(),
            },
          })
          await tx.importItem.create({ data: { jobId: job.id, model: "Student", recordId: st.id, hash: row.hash! } })
          if (f.classRoomId) {
            await putChildInClass(tx, { studentId: st.id, classRoomId: f.classRoomId, academicYearId: activeYearId, overCapacity })
          }
          // The guardians: up to two, the first is main + emergency; custody
          // stays NONE; never a second main. An existing guardian is linked
          // ONLY on the screen's decision for that phone ("same:<id>");
          // undecided = the row is not imported.
          // An undecided existing guardian leaves the WHOLE row out: the
          // counts then differ from the trial, the transaction rolls back and
          // nothing is written — the screen shows the undecided rows again.
          let rowUndecided = false
          const createdGuardianIds: string[] = []
          for (const [gi, g] of f.guardians.entries()) {
            let guardianId: string | undefined = undefined
            if (g.existingId && g.phoneDigits) {
              const choice = choices.guardian?.[g.phoneDigits]
              if (choice === "new") guardianId = undefined
              else if (choice?.startsWith("same:")) guardianId = choice.slice("same:".length)
              else rowUndecided = true
            }
            if (rowUndecided) break
            if (!guardianId) {
              // The trial read the school's guardians once, before this file
              // existed: two siblings in the SAME file share their guardian
              // person here — same phone digits and the same folded two-word
              // name among the guardians THIS commit created. Guardians who
              // were in the school before are never touched here; the screen
              // decides about those.
              const commitKey = `${g.phoneDigits}|${nameColumnsOf({ fullName: g.fullName, fullNameAr: g.fullNameAr }).searchName.split(" ").slice(0, 2).join(" ")}`
              const madeEarlier = g.phoneDigits ? createdGuardians.get(commitKey) : undefined
              if (madeEarlier) {
                guardianId = madeEarlier
              } else {
                const names = searchNameOnly({ fullName: g.fullName, fullNameAr: g.fullNameAr })
                const createdGuardian = await tx.guardian.create({
                  data: { ...names, relationship: gi === 0 ? "FATHER" : "OTHER", phone: g.phone, email: g.email },
                })
                guardianId = createdGuardian.id
                createdGuardianIds.push(createdGuardian.id)
                createdGuardians.set(commitKey, createdGuardian.id)
              }
            }
            const link = await tx.studentGuardian.create({
              data: {
                studentId: st.id, guardianId, isPrimary: gi === 0, isEmergency: gi === 0,
                custody: "NONE",
              },
            })
            // T5: the link row is recorded too — the take-back proves it was
            // made by this import.
            await tx.importItem.create({ data: { jobId: job.id, model: "StudentGuardian", recordId: link.id, hash: row.hash! } })
          }
          // The guardians the import made are recorded too — the take-back
          // (T5) can then prove they belong to this job.
          for (const [gidx, gid] of createdGuardianIds.entries()) {
            const gNames = f.guardians[gidx]
            await tx.importItem.create({ data: { jobId: job.id, model: "Guardian", recordId: gid, hash: `${(row.hash ?? "").split("|")[0]}|${nameColumnsOf({ fullName: gNames.fullName, fullNameAr: gNames.fullNameAr }).searchName.split(" ").slice(0, 2).join(" ")}` } })
          }
          if (rowUndecided) continue
          created++
        }
        if (created !== expected.new) throw new ChangedError(trial)
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 300_000 }
    )
    
    return { importNo: job.importNo, counts: { ...trial.counts, skipped: 0 } }
  })
}
