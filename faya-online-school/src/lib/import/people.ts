// T4: staff, students and guardians. Who is who is decided here, once for
// all three kinds:
// - a person in the school is never changed by an import;
// - the same phone AND the same name inside one file is one guardian;
// - a guardian who is in the school already is never linked by itself: staff
//   answer "the same person" or "somebody else", and a row without an answer
//   is not imported;
// - a guardian who is blocked for a child cannot come back for that child,
//   whatever staff answer. The comparing is the handover check's own
//   (pickup-block.ts), not a second one.
import { putChildInClass } from "@/lib/class-seats"
import { requiredNameColumns, searchNameOnly } from "@/lib/name-search"
import { numberSeries } from "@/lib/next-number"
import { normalizePhone } from "@/lib/phone"
import { matchesBlockedGuardian, type BlockedGuardian } from "@/lib/pickup-block"
import {
  add, closeTrial, openTrial, sameName, squash,
  type Choices, type Client, type GuardianInfo, type GuardianQuestion, type Made, type PersonInfo, type PersonQuestion, type RowReader, type Trial, type Tx,
} from "./core"
import type { ParsedCsv } from "./reader"
import { CellFault, parseDateValue, parseEmail, parseGender, parsePhone, parseRelationship, parseYesNo } from "./values"

const dayOf = (d: Date) => d.toISOString().slice(0, 10)

/** Reads a phone and says when its first 0 was added again. */
function phoneOf(row: RowReader, key: string): string | null {
  const read = row.optional(key, parsePhone)
  if (read?.fixed) row.remark(key, "PHONE_ZERO", { value: read.phone })
  return read?.phone || null
}

/** One list under several names: everybody who shares a key. */
class Index<T> {
  private map = new Map<string, T[]>()
  put(key: string, value: T): void {
    if (!key) return
    const list = this.map.get(key)
    if (list) list.push(value)
    else this.map.set(key, [value])
  }
  get(key: string): T[] {
    return this.map.get(key) ?? []
  }
}

const nameKeys = (p: { fullName: string | null; fullNameAr: string | null }) => [...new Set([squash(p.fullName), squash(p.fullNameAr)])].filter(Boolean)

/** Staff's answer for a "maybe the same person" row. */
function answerOf(choices: Choices, line: number): "new" | "skip" | null {
  const c = choices.row?.[String(line)]
  return c === "new" || c === "skip" ? c : null
}

// ---------------------------------------------------------------- staff

const STAFF_COLUMNS: Record<string, string[]> = {
  employeeNo: ["staff number", "employee number", "employeeno", "رقم الموظف", "رقم المعلم", "الرقم الوظيفي"],
  fullName: ["name", "full name", "name (english)", "english name", "الاسم (بالإنجليزية)", "الاسم بالإنجليزية", "الاسم"],
  fullNameAr: ["name arabic", "arabic name", "name (arabic)", "الاسم (بالعربية)", "الاسم بالعربية"],
  gender: ["gender", "sex", "الجنس", "النوع"],
  position: ["position", "job", "المنصب", "الوظيفة"],
  isTeacher: ["teacher", "is teacher", "معلم"],
  hireDate: ["start date", "hire date", "تاريخ المباشرة", "تاريخ البدء", "تاريخ التعيين"],
  phone: ["phone", "mobile", "الهاتف", "الجوال", "رقم الهاتف"],
  email: ["email", "e-mail", "البريد", "البريد الإلكتروني"],
  qualification: ["qualification", "المؤهل"],
  specialization: ["subject", "specialization", "التخصص", "المادة"],
  department: ["department", "القسم"],
}

export interface NewEmployee {
  employeeNo: string | null
  fullName: string
  fullNameAr: string | null
  gender: string | null
  position: string
  isTeacher: boolean
  hireDate: Date
  phone: string | null
  email: string | null
  qualification: string | null
  specialization: string | null
  departmentId: string | null
}

export async function trialStaff(client: Client, parsed: ParsedCsv, choices: Choices): Promise<Trial<NewEmployee>> {
  const { trial, rows } = openTrial<NewEmployee>(parsed, STAFF_COLUMNS, ["fullName", "position", "hireDate"])
  if (rows.length === 0) return closeTrial(trial)
  const departments = await client.department.findMany({ select: { id: true, name: true, nameAr: true } })
  const staff = await client.employee.findMany({
    select: { id: true, employeeNo: true, fullName: true, fullNameAr: true, gender: true, position: true, isTeacher: true, hireDate: true, phone: true, email: true, qualification: true, specialization: true },
  })
  const byNo = new Map(staff.map((e) => [squash(e.employeeNo), e]))
  const byName = new Index<(typeof staff)[number]>()
  for (const e of staff) for (const k of nameKeys(e)) byName.put(k, e)
  const fileNo = new Map<string, number>()
  const fileName = new Index<number>()

  for (const { line, row } of rows) {
    const employeeNo = row.short("employeeNo", 30)
    const fullName = row.required("fullName", 120, 2)
    const fullNameAr = row.short("fullNameAr", 120)
    const gender = row.optional("gender", parseGender)
    const position = row.required("position", 80, 2)
    const isTeacher = row.optional("isTeacher", parseYesNo) ?? false
    const hireDate = row.value("hireDate", parseDateValue)?.date ?? null
    const phone = phoneOf(row, "phone")
    const email = row.optional("email", parseEmail)
    const qualification = row.short("qualification", 120)
    const specialization = row.short("specialization", 120)
    const department = row.text("department")
    const departmentId = department ? (departments.find((d) => squash(d.name) === squash(department) || squash(d.nameAr) === squash(department))?.id ?? null) : null
    if (department && !departmentId) row.fault("department", "NO_DEPARTMENT")

    const names = { fullName, fullNameAr }
    const holder = employeeNo ? byNo.get(squash(employeeNo)) : undefined
    if (employeeNo && fileNo.has(squash(employeeNo))) row.fault("employeeNo", "NUMBER_TWICE", { line: fileNo.get(squash(employeeNo))! })
    else if (holder && fullName && !sameName(holder, names)) row.fault("employeeNo", "NUMBER_TAKEN", { value: employeeNo! })
    if (row.faults.length > 0 || !hireDate) {
      add(trial, row.result("fault"))
      continue
    }
    if (employeeNo) fileNo.set(squash(employeeNo), line)

    const namesakes = [...new Set(nameKeys(names).flatMap((k) => byName.get(k)))]
    // Without a number, the same name with one more thing in common is the
    // same person: the phone, the email or the day they started.
    const sure = holder ?? (employeeNo ? undefined : namesakes.find((e) =>
      (phone && normalizePhone(e.phone) === normalizePhone(phone)) || (email && e.email?.toLowerCase() === email) || dayOf(e.hireDate) === dayOf(hireDate)))
    if (sure) {
      row.compare("fullNameAr", sure.fullNameAr, fullNameAr)
      row.compare("gender", sure.gender, gender)
      row.compare("position", sure.position, position)
      if (row.text("isTeacher")) row.compare("isTeacher", String(sure.isTeacher), String(isTeacher))
      row.compare("hireDate", dayOf(sure.hireDate), dayOf(hireDate))
      if (phone && normalizePhone(sure.phone) !== normalizePhone(phone)) row.compare("phone", sure.phone, phone)
      row.compare("email", sure.email, email)
      row.compare("qualification", sure.qualification, qualification)
      row.compare("specialization", sure.specialization, specialization)
      add(trial, row.result("exists"))
      continue
    }
    const earlier = nameKeys(names).flatMap((k) => fileName.get(k))[0] ?? null
    for (const k of nameKeys(names)) fileName.put(k, line)
    let person: PersonQuestion | undefined
    if (namesakes.length > 0 || earlier) {
      const choice = answerOf(choices, line)
      person = { matches: namesakes.map((e) => ({ id: e.id, number: e.employeeNo, fullName: e.fullName, fullNameAr: e.fullNameAr })), line: namesakes.length > 0 ? null : earlier, choice }
      if (choice !== "new") {
        add(trial, row.result(choice === "skip" ? "exists" : "ask", { person }))
        continue
      }
    }
    add(trial, row.result("new", { person }), { employeeNo, fullName, fullNameAr, gender, position, isTeacher, hireDate, phone, email, qualification, specialization, departmentId })
  }
  return closeTrial(trial)
}

export async function writeStaff(tx: Tx, schoolId: string, plan: { data: NewEmployee }[]): Promise<Made[]> {
  const nextNo = await numberSeries(tx, "employee", plan.map((p) => p.data.employeeNo))
  const made: Made[] = []
  for (const { data } of plan) {
    const { fullName, fullNameAr, employeeNo, ...fields } = data
    const e = await tx.employee.create({ data: { schoolId, ...fields, employeeNo: employeeNo ?? nextNo(), ...searchNameOnly({ fullName, fullNameAr }) } })
    made.push({ model: "Employee", recordId: e.id })
  }
  return made
}

// ---------------------------------------------------------------- guardians of a row

interface GuardianRow {
  column: string
  fullName: string
  fullNameAr: string | null
  relationship: string
  phone: string
  email: string | null
  /** The person in the school whom staff chose, or null for a new one. */
  existingId: string | null
}

interface KnownGuardian extends GuardianInfo {
  email: string | null
}

/** Everybody who is a guardian in the school, read once, by phone. */
async function guardianBook(client: Client) {
  const all = await client.guardian.findMany({
    select: {
      id: true, fullName: true, fullNameAr: true, relationship: true, phone: true, email: true, userId: true,
      students: { select: { studentId: true, accessBlocked: true, student: { select: { id: true, studentNo: true, fullName: true, fullNameAr: true } } } },
    },
  })
  const byPhone = new Index<KnownGuardian>()
  const ofChild = new Index<KnownGuardian>()
  const blockedOf = new Map<string, BlockedGuardian[]>()
  for (const g of all) {
    const info: KnownGuardian = {
      id: g.id, fullName: g.fullName, fullNameAr: g.fullNameAr, relationship: g.relationship, phone: g.phone, email: g.email,
      hasLogin: g.userId !== null, blocked: g.students.some((s) => s.accessBlocked), sameName: false,
      children: g.students.map((s) => ({ id: s.student.id, number: s.student.studentNo, fullName: s.student.fullName, fullNameAr: s.student.fullNameAr })),
    }
    byPhone.put(normalizePhone(g.phone), info)
    for (const s of g.students) {
      ofChild.put(s.studentId, info)
      if (s.accessBlocked) blockedOf.set(s.studentId, [...(blockedOf.get(s.studentId) ?? []), { fullName: g.fullName, fullNameAr: g.fullNameAr, phone: g.phone }])
    }
  }
  return { byPhone, ofChild, blockedOf }
}
type GuardianBook = Awaited<ReturnType<typeof guardianBook>>

/** Reads the cells of one guardian. null: the cells are empty, or a fault. */
function readGuardian(row: RowReader, keys: { name: string; ar: string; rel: string; phone: string; email: string }): GuardianRow | null {
  const fullName = row.short(keys.name, 120, 2)
  const fullNameAr = row.short(keys.ar, 120)
  const phone = phoneOf(row, keys.phone)
  const email = row.optional(keys.email, parseEmail)
  const relationship = row.optional(keys.rel, parseRelationship)
  const given = [keys.name, keys.ar, keys.phone, keys.email, keys.rel].some((k) => row.text(k))
  if (!given) return null
  const name = fullName ?? fullNameAr
  if (!name) row.fault(keys.name, "GUARDIAN_NO_NAME")
  if (!row.text(keys.phone)) row.fault(keys.phone, "GUARDIAN_NO_PHONE")
  if (!row.text(keys.rel)) row.remark(keys.rel, "RELATIONSHIP_EMPTY")
  if (!name || !phone) return null
  return { column: keys.phone, fullName: name, fullNameAr, relationship: relationship ?? "OTHER", phone, email, existingId: null }
}

/** True when this guardian is, or may be, one who is blocked for the child. */
function isBlocked(blocked: BlockedGuardian[] | undefined, g: { fullName: string; fullNameAr: string | null; phone: string }): boolean {
  if (!blocked?.length) return false
  return [g.fullName, g.fullNameAr].some((name) => name && matchesBlockedGuardian(blocked, { name, phone: g.phone }))
}

/** Puts the question "the same person?" for a guardian whose phone is known,
 *  and takes staff's answer when it names one of the people offered. */
function askAbout(row: RowReader, g: GuardianRow, book: GuardianBook, choices: Choices): GuardianQuestion | null {
  const known = book.byPhone.get(normalizePhone(g.phone))
  if (known.length === 0) return null
  const key = `${normalizePhone(g.phone)}|${squash(g.fullName)}|${squash(g.fullNameAr)}`
  const choice = choices.guardian?.[key] ?? null
  if (choice?.startsWith("same:")) {
    const id = choice.slice("same:".length)
    if (known.some((k) => k.id === id)) g.existingId = id
    else row.fault(g.column, "CHOICE")
  }
  return {
    key, name: g.fullName, phone: g.phone, choice: choice === "new" || g.existingId ? choice : null,
    matches: known.map((k) => ({ id: k.id, fullName: k.fullName, fullNameAr: k.fullNameAr, relationship: k.relationship, phone: k.phone, hasLogin: k.hasLogin, blocked: k.blocked, children: k.children, sameName: sameName(k, g) })),
  }
}

/** The guardians the file itself brings: one phone with two names is two
 *  people, which staff should know. */
class FilePhones {
  private byPhone = new Index<{ fullName: string; fullNameAr: string | null }>()
  remark(row: RowReader, g: GuardianRow): void {
    const key = normalizePhone(g.phone)
    const earlier = this.byPhone.get(key)
    if (earlier.length > 0 && !earlier.some((e) => sameName(e, g))) row.remark(g.column, "OTHER_NAME_SAME_PHONE")
    this.byPhone.put(key, g)
  }
}

/** Makes the guardians of an import, and finds the ones it made before. */
function guardianMaker(tx: Tx, made: Made[]) {
  const byPhone = new Index<{ id: string; fullName: string; fullNameAr: string | null }>()
  return async (g: GuardianRow): Promise<string> => {
    if (g.existingId) return g.existingId
    const earlier = byPhone.get(normalizePhone(g.phone)).find((e) => sameName(e, g))
    if (earlier) return earlier.id
    const person = await tx.guardian.create({ data: { ...searchNameOnly({ fullName: g.fullName, fullNameAr: g.fullNameAr }), relationship: g.relationship, phone: g.phone, email: g.email } })
    byPhone.put(normalizePhone(g.phone), { id: person.id, fullName: g.fullName, fullNameAr: g.fullNameAr })
    made.push({ model: "Guardian", recordId: person.id })
    return person.id
  }
}

// ---------------------------------------------------------------- students

const STUDENT_COLUMNS: Record<string, string[]> = {
  studentNo: ["student number", "studentno", "الرقم المدرسي", "رقم الطالب"],
  fullName: ["name", "full name", "name (english)", "english name", "student name", "الاسم (بالإنجليزية)", "الاسم بالإنجليزية"],
  fullNameAr: ["name arabic", "arabic name", "name (arabic)", "الاسم (بالعربية)", "الاسم بالعربية", "الاسم", "اسم الطالب", "الاسم الكامل"],
  firstNameAr: ["first name arabic", "first name (arabic)", "الاسم الأول"],
  fatherNameAr: ["father name arabic", "father's name (arabic)", "اسم الأب"],
  grandfatherNameAr: ["grandfather name arabic", "grandfather's name (arabic)", "اسم الجد"],
  familyNameAr: ["family name arabic", "family name (arabic)", "اسم العائلة", "اللقب"],
  gender: ["gender", "sex", "الجنس", "النوع"],
  dateOfBirth: ["date of birth", "dob", "birth date", "تاريخ الميلاد"],
  nationality: ["nationality", "الجنسية"],
  address: ["address", "العنوان"],
  previousSchool: ["previous school", "المدرسة السابقة"],
  className: ["class", "الصف (الفصل)", "الفصل", "الصف"],
  guardian1Name: ["guardian 1 name", "guardian name", "first guardian name", "اسم ولي الأمر ١", "اسم ولي الأمر"],
  guardian1Ar: ["guardian 1 arabic name", "guardian 1 name arabic", "الاسم بالعربية لولي الأمر ١", "اسم ولي الأمر ١ بالعربية"],
  guardian1Rel: ["guardian 1 relationship", "صلة ولي الأمر ١", "صلة القرابة"],
  guardian1Phone: ["guardian 1 phone", "guardian phone", "هاتف ولي الأمر ١", "هاتف ولي الأمر"],
  guardian1Email: ["guardian 1 email", "guardian email", "بريد ولي الأمر ١", "بريد ولي الأمر"],
  guardian2Name: ["guardian 2 name", "second guardian name", "اسم ولي الأمر ٢"],
  guardian2Ar: ["guardian 2 arabic name", "guardian 2 name arabic", "الاسم بالعربية لولي الأمر ٢", "اسم ولي الأمر ٢ بالعربية"],
  guardian2Rel: ["guardian 2 relationship", "صلة ولي الأمر ٢"],
  guardian2Phone: ["guardian 2 phone", "هاتف ولي الأمر ٢"],
  guardian2Email: ["guardian 2 email", "بريد ولي الأمر ٢"],
}

/** True when the file brings guardians, whatever language its titles are in. */
export const hasGuardianColumns = (columns: (string | null)[]) => columns.some((c) => c?.startsWith("guardian"))

export interface NewStudent {
  studentNo: string | null
  names: ReturnType<typeof requiredNameColumns>
  gender: string
  dateOfBirth: Date
  nationality: string | null
  address: string | null
  previousSchool: string | null
  classRoomId: string | null
  guardians: GuardianRow[]
}

const classKey = (v: string) => squash(v).replace(/[\s()]/g, "")

export async function trialStudents(client: Client, parsed: ParsedCsv, activeYearId: string, choices: Choices): Promise<Trial<NewStudent>> {
  const { trial, rows } = openTrial<NewStudent>(parsed, STUDENT_COLUMNS, ["fullName", "gender", "dateOfBirth", "className"])
  if (rows.length === 0) return closeTrial(trial)

  const students = await client.student.findMany({
    select: { id: true, studentNo: true, fullName: true, fullNameAr: true, dateOfBirth: true, gender: true, nationality: true, address: true, previousSchool: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
  })
  const infoOf = (s: (typeof students)[number]): PersonInfo => ({ id: s.id, number: s.studentNo, fullName: s.fullName, fullNameAr: s.fullNameAr, className: s.currentClass?.name ?? null, classNameAr: s.currentClass?.nameAr ?? null })
  const byNo = new Map(students.map((s) => [squash(s.studentNo), s]))
  const byName = new Index<(typeof students)[number]>()
  for (const s of students) for (const k of nameKeys(s)) byName.put(`${k}|${dayOf(s.dateOfBirth)}`, s)

  // The classes of the active year only, by every name they may carry.
  const classes = await client.classRoom.findMany({ where: { academicYearId: activeYearId, isActive: true }, include: { gradeLevel: { select: { level: true } } } })
  const classByName = new Index<(typeof classes)[number]>()
  for (const c of classes) {
    const names = [c.name, c.nameAr, ...(c.section ? [`${c.gradeLevel.level}-${c.section}`, `${c.gradeLevel.level}${c.section}`] : [])]
    for (const k of new Set(names.map(classKey))) classByName.put(k, c)
  }
  const taken = new Map((await client.enrollment.groupBy({ by: ["classRoomId"], where: { status: "ACTIVE", classRoomId: { in: classes.map((c) => c.id) } }, _count: { _all: true } })).map((t) => [t.classRoomId, t._count._all]))
  const coming = new Map<string, number>()
  const missing = new Map<string, number>()

  const book = await guardianBook(client)
  const phones = new FilePhones()
  const fileNo = new Map<string, number>()
  const fileName = new Index<number>()

  for (const { line, row } of rows) {
    const studentNo = row.short("studentNo", 30)
    const fullName = row.required("fullName", 120, 2)
    const fullNameAr = row.short("fullNameAr", 120)
    const parts = { firstNameAr: row.short("firstNameAr", 60), fatherNameAr: row.short("fatherNameAr", 60), grandfatherNameAr: row.short("grandfatherNameAr", 60), familyNameAr: row.short("familyNameAr", 60) }
    if (Object.values(parts).some(Boolean) && !(parts.firstNameAr && parts.familyNameAr)) row.fault(parts.firstNameAr ? "familyNameAr" : "firstNameAr", "PARTS")
    const gender = row.value("gender", parseGender)
    const dateOfBirth = row.value("dateOfBirth", (v) => {
      const read = parseDateValue(v)
      if (read.date.getTime() > Date.now()) throw new CellFault("DATE_RANGE")
      return read
    })?.date ?? null
    const nationality = row.short("nationality", 60)
    const address = row.short("address", 200)
    const previousSchool = row.short("previousSchool", 120)

    const className = row.text("className")
    const found = className ? classByName.get(classKey(className)) : []
    if (className && found.length === 0) row.fault("className", "NO_CLASS_NAMED", { value: className })
    if (found.length > 1) row.fault("className", "TWO_CLASSES_NAMED", { value: className })
    const cls = found.length === 1 ? found[0] : null

    const guardians = (["guardian1", "guardian2"] as const)
      .map((p) => readGuardian(row, { name: `${p}Name`, ar: `${p}Ar`, rel: `${p}Rel`, phone: `${p}Phone`, email: `${p}Email` }))
      .filter((g): g is GuardianRow => g !== null)
    if (guardians.length === 2 && normalizePhone(guardians[0].phone) === normalizePhone(guardians[1].phone) && sameName(guardians[0], guardians[1])) row.fault("guardian2Name", "GUARDIAN_TWICE")

    if (row.faults.length > 0 || !gender || !dateOfBirth) {
      add(trial, row.result("fault"))
      continue
    }
    const names = requiredNameColumns({ fullName, fullNameAr, ...parts })

    // Is the child there already?
    const holder = studentNo ? byNo.get(squash(studentNo)) : undefined
    if (studentNo && fileNo.has(squash(studentNo))) row.fault("studentNo", "NUMBER_TWICE", { line: fileNo.get(squash(studentNo))! })
    else if (holder && !sameName(holder, names)) row.fault("studentNo", "NUMBER_TAKEN", { value: studentNo! })
    if (studentNo && !fileNo.has(squash(studentNo))) fileNo.set(squash(studentNo), line)
    const keys = nameKeys(names).map((k) => `${k}|${dayOf(dateOfBirth)}`)
    const namesakes = [...new Set(keys.flatMap((k) => byName.get(k)))]
    const sure = holder ?? (studentNo ? undefined : namesakes[0])

    // A guardian who is blocked for this child stops the row, also when the
    // row says that it is another child with the same name and birthday.
    const maybe = [...(holder ? [holder] : []), ...namesakes]
    for (const g of guardians) if (maybe.some((s) => isBlocked(book.blockedOf.get(s.id), g))) row.fault(g.column, "BLOCKED")
    if (row.faults.length > 0) {
      add(trial, row.result("fault"))
      continue
    }
    if (sure) {
      row.compare("fullNameAr", sure.fullNameAr, names.fullNameAr)
      row.compare("gender", sure.gender, gender)
      row.compare("dateOfBirth", dayOf(sure.dateOfBirth), dayOf(dateOfBirth))
      row.compare("nationality", sure.nationality, nationality)
      row.compare("address", sure.address, address)
      row.compare("previousSchool", sure.previousSchool, previousSchool)
      if (cls && cls.id !== sure.currentClass?.id) row.compare("className", sure.currentClass?.name, cls.name)
      add(trial, row.result("exists"))
      continue
    }

    const earlier = keys.flatMap((k) => fileName.get(k))[0] ?? null
    for (const k of keys) fileName.put(k, line)
    let person: PersonQuestion | undefined
    if (namesakes.length > 0 || earlier) {
      const choice = answerOf(choices, line)
      person = { matches: namesakes.map(infoOf), line: namesakes.length > 0 ? null : earlier, choice }
      if (choice === "skip") {
        add(trial, row.result("exists", { person }))
        continue
      }
    }
    const questions = guardians.map((g) => askAbout(row, g, book, choices)).filter((q): q is GuardianQuestion => q !== null)
    for (const g of guardians) phones.remark(row, g)
    const chosen = guardians.map((g) => g.existingId).filter(Boolean)
    if (chosen.length === 2 && chosen[0] === chosen[1]) row.fault("guardian2Name", "GUARDIAN_TWICE")
    const open = (person && !person.choice) || questions.some((q) => !q.choice)
    if (row.faults.length > 0 || open) {
      add(trial, row.result("ask", { person, guardians: questions }))
      continue
    }

    // The seat comes last: only a row that is really imported takes one.
    if (cls) {
      const before = coming.get(cls.id) ?? 0
      const takenNow = taken.get(cls.id) ?? 0
      if (takenNow + before >= cls.capacity) {
        missing.set(cls.id, (missing.get(cls.id) ?? 0) + 1)
        row.fault("className", "CLASS_FULL", { value: cls.name, capacity: cls.capacity, taken: takenNow, before })
        add(trial, row.result("fault", { person, guardians: questions }))
        continue
      }
      coming.set(cls.id, before + 1)
    } else {
      trial.withoutClass++
      row.remark("className", "WITHOUT_CLASS")
    }
    add(trial, row.result("new", { person, guardians: questions }), { studentNo, names, gender, dateOfBirth, nationality, address, previousSchool, classRoomId: cls?.id ?? null, guardians })
  }
  trial.seats = classes.filter((c) => missing.has(c.id)).map((c) => ({ name: c.name, nameAr: c.nameAr, missing: missing.get(c.id)! }))
  return closeTrial(trial)
}

export async function writeStudents(tx: Tx, schoolId: string, activeYearId: string, plan: { data: NewStudent }[]): Promise<Made[]> {
  const made: Made[] = []
  const nextNo = await numberSeries(tx, "student", plan.map((p) => p.data.studentNo))
  const guardianOf = guardianMaker(tx, made)
  const ids: string[] = []
  for (const { data } of plan) {
    const student = await tx.student.create({
      data: {
        schoolId, studentNo: data.studentNo ?? nextNo(), ...data.names,
        gender: data.gender, dateOfBirth: data.dateOfBirth, nationality: data.nationality, address: data.address, previousSchool: data.previousSchool,
        status: "ACTIVE", enrolledAt: new Date(),
      },
    })
    ids.push(student.id)
    made.push({ model: "Student", recordId: student.id })
    if (data.classRoomId) await putChildInClass(tx, { studentId: student.id, classRoomId: data.classRoomId, academicYearId: activeYearId })
    // The first guardian is the main one and the emergency contact. Custody
    // is never imported.
    for (const [i, g] of data.guardians.entries()) {
      const link = await tx.studentGuardian.create({ data: { studentId: student.id, guardianId: await guardianOf(g), isPrimary: i === 0, isEmergency: i === 0, custody: "NONE" } })
      made.push({ model: "StudentGuardian", recordId: link.id })
    }
  }
  // putChildInClass wrote the places in the classes: they belong to the import.
  const places = await tx.enrollment.findMany({ where: { academicYearId: activeYearId, student: { schoolId } }, select: { id: true, studentId: true } })
  const mine = new Set(ids)
  for (const p of places) if (mine.has(p.studentId)) made.push({ model: "Enrollment", recordId: p.id })
  return made
}

// ---------------------------------------------------------------- guardians of children who are there

const GUARDIAN_COLUMNS: Record<string, string[]> = {
  studentNo: ["student number", "studentno", "الرقم المدرسي", "رقم الطالب"],
  guardianName: ["guardian name", "name", "اسم ولي الأمر"],
  guardianAr: ["guardian arabic name", "guardian name arabic", "name arabic", "الاسم بالعربية لولي الأمر", "اسم ولي الأمر بالعربية"],
  relationship: ["relationship", "صلة القرابة"],
  phone: ["phone", "guardian phone", "الهاتف", "هاتف ولي الأمر"],
  email: ["email", "guardian email", "البريد", "بريد ولي الأمر"],
}

export interface NewGuardianLink {
  studentId: string
  guardian: GuardianRow
}

export async function trialGuardians(client: Client, parsed: ParsedCsv, choices: Choices): Promise<Trial<NewGuardianLink>> {
  const { trial, rows } = openTrial<NewGuardianLink>(parsed, GUARDIAN_COLUMNS, ["studentNo", "guardianName", "phone"])
  if (rows.length === 0) return closeTrial(trial)
  const byNo = new Map((await client.student.findMany({ select: { id: true, studentNo: true } })).map((s) => [squash(s.studentNo), s.id]))
  const book = await guardianBook(client)
  const phones = new FilePhones()
  const inFile = new Index<{ line: number; fullName: string; fullNameAr: string | null }>()

  for (const { line, row } of rows) {
    const studentNo = row.required("studentNo", 30)
    const studentId = studentNo ? byNo.get(squash(studentNo)) : undefined
    if (studentNo && !studentId) row.fault("studentNo", "NO_CHILD_NUMBER", { value: studentNo })
    const g = readGuardian(row, { name: "guardianName", ar: "guardianAr", rel: "relationship", phone: "phone", email: "email" })
    if (!g && row.faults.length === 0) row.fault("guardianName", "EMPTY")
    if (g && studentId) {
      if (isBlocked(book.blockedOf.get(studentId), g)) row.fault("phone", "BLOCKED")
      const fileKey = `${studentId}|${normalizePhone(g.phone)}`
      const earlier = inFile.get(fileKey).find((e) => sameName(e, g))
      if (earlier) row.fault("guardianName", "TWICE", { line: earlier.line })
      else inFile.put(fileKey, { line, fullName: g.fullName, fullNameAr: g.fullNameAr })
    }
    if (row.faults.length > 0 || !g || !studentId) {
      add(trial, row.result("fault"))
      continue
    }
    const linked = book.ofChild.get(studentId)
    const there = linked.find((k) => normalizePhone(k.phone) === normalizePhone(g.phone) && sameName(k, g))
    const question = there ? null : askAbout(row, g, book, choices)
    const chosen = there ?? linked.find((k) => k.id === g.existingId)
    if (chosen && row.faults.length === 0) {
      if (row.text("relationship")) row.compare("relationship", chosen.relationship, g.relationship)
      row.compare("email", chosen.email, g.email)
      add(trial, row.result("exists"))
      continue
    }
    phones.remark(row, g)
    const guardians = question ? [question] : []
    if (row.faults.length > 0 || (question && !question.choice)) {
      add(trial, row.result("ask", { guardians }))
      continue
    }
    add(trial, row.result("new", { guardians }), { studentId, guardian: g })
  }
  return closeTrial(trial)
}

export async function writeGuardians(tx: Tx, plan: { data: NewGuardianLink }[]): Promise<Made[]> {
  const made: Made[] = []
  const guardianOf = guardianMaker(tx, made)
  for (const { data } of plan) {
    const guardianId = await guardianOf(data.guardian)
    // Never a second main guardian, and never the same link twice.
    if (await tx.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: data.studentId, guardianId } } })) continue
    const first = (await tx.studentGuardian.count({ where: { studentId: data.studentId, isPrimary: true } })) === 0
    const link = await tx.studentGuardian.create({ data: { studentId: data.studentId, guardianId, isPrimary: first, isEmergency: first, custody: "NONE" } })
    made.push({ model: "StudentGuardian", recordId: link.id })
  }
  return made
}
