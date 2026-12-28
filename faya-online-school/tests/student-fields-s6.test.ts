/**
 * S6 — the student page and GET students/[id] follow the same field rules,
 * and a teacher who is also a parent keeps the family view for their own
 * child only.
 *
 * Faults on safety/s5-money:
 *  - src/app/admin/students/[id]/page.tsx reads the database itself: a
 *    librarian, a health officer and an accountant get every guardian's phone
 *    and all invoices from the page, and blockedReason reaches the browser for
 *    everybody; a teacher of the other class gets the whole page in the 307
 *    body;
 *  - GET students/[id] removes a few fields and hands out the rest — the
 *    librarian, health officer and accountant still get address, birth date,
 *    nationality, notes and the leaving fields;
 *  - a teacher who is also a parent sees the invoices of every student in
 *    their classes and the guardians' phones on the students list, because
 *    isFamily and hasPermission look at the PARENT role.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

// The page's client panels are stand-ins: their props stay in the returned
// tree, which is exactly what the leak check reads.
jest.mock("@/components/app/guardians-panel", () => ({ GuardiansPanel: () => null }))
jest.mock("@/components/app/health-card", () => ({ HealthCard: () => null }))
jest.mock("@/components/app/invite-button", () => ({ InviteButton: () => null }))
jest.mock("@/components/app/student-documents-discipline", () => ({
  DocumentsPanel: () => null,
  DisciplinePanel: () => null,
  StatusActions: () => null,
}))

import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { PATCH as guardiansPATCH } from "@/app/api/v1/students/[id]/guardians/route"
import { GET as studentGET } from "@/app/api/v1/students/[id]/route"
import { GET as studentListGET } from "@/app/api/v1/students/route"
import { GET as financeGET } from "@/app/api/v1/finance/route"
import { db } from "@/lib/prisma"
import StudentPage from "@/app/admin/students/[id]/page"

jest.setTimeout(240_000)

let s: TestSchool
let otherClassStudentId = ""
let neutralClassStudentId = ""
let teacherParentUserId = ""
let teacherChildId = ""

/** Serialises a React element tree (types, props, children) to searchable text. */
function serialize(node: unknown): string {
  if (node === null || node === undefined || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(serialize).join("|")
  const el = node as { type?: unknown; props?: unknown }
  if (el.type !== undefined && el.props !== undefined && typeof el.props === "object") {
    const name = typeof el.type === "function" ? (el.type as { name?: string }).name || "fn" : String(el.type)
    return `<${name}>${serialize(el.props)}</${name}>`
  }
  if (typeof node === "object") {
    return Object.entries(node as Record<string, unknown>)
      .filter(([k]) => !["$$typeof", "_owner", "_store", "_self", "_source", "key"].includes(k))
      .map(([k, v]) => `${k}=${serialize(v)}`)
      .join("|")
  }
  return ""
}

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  await signInAs("SCHOOL_ADMIN")

  // A pupil in the other class, taught by nobody.
  const oneB = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-1B", fullName: "Pupil 1B", fullNameAr: "Pupil 1B", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.otherClassId },
  })
  await db.enrollment.create({ data: { studentId: oneB.id, classRoomId: s.otherClassId, academicYearId: s.yearId } })
  otherClassStudentId = oneB.id
  await db.invoice.create({ data: { schoolId: s.schoolId, studentId: oneB.id, invoiceNo: "INV-1B", subtotal: 50, total: 50, paid: 0 } })

  // A neutral pupil in 1A (the teacher's class) who is nobody's child.
  const neutral = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-1A2", fullName: "Pupil 1A neutral", fullNameAr: "Pupil 1A neutral", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId },
  })
  await db.enrollment.create({ data: { studentId: neutral.id, classRoomId: s.classRoomId, academicYearId: s.yearId } })
  neutralClassStudentId = neutral.id

  // The other family's guardian is blocked, with the reason the test looks for.
  const blocked = await call(guardiansPATCH, "/x", {
    method: "PATCH",
    params: { id: s.other.studentId },
    body: { guardianId: s.other.guardianId, accessBlocked: true, blockedReason: "Recorded on the link only" },
  })
  expect(["the block was stored", blocked.status]).toEqual(["the block was stored", 200])

  // A teacher who is also a parent, with their own child in their class.
  teacherParentUserId = await signInAs("TEACHER")
  // signInAs(role, userId) only re-signs; the PARENT role row must be added
  // for real, so getFreshSession derives both roles from the database.
  const parentRole = await db.role.upsert({ where: { key: "PARENT" }, update: {}, create: { key: "PARENT", name: "PARENT", nameAr: "PARENT" } })
  await db.userRole.create({ data: { userId: teacherParentUserId, roleId: parentRole.id } })
  const employee = await db.employee.create({
    data: { schoolId: s.schoolId, userId: teacherParentUserId, employeeNo: "E-TP", fullName: "Teacher Parent", fullNameAr: "Teacher Parent", position: "Teacher", hireDate: DAY, isTeacher: true },
  })
  // Their own subject in the shared class (the fixture subject is taken).
  const tpSubject = await db.subject.create({ data: { schoolId: s.schoolId, code: "MUS", name: "Music", nameAr: "Music" } })
  await db.classSubject.create({ data: { classRoomId: s.classRoomId, subjectId: tpSubject.id, teacherId: employee.id } })
  const child = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-TP", fullName: "Teacher Parent child", fullNameAr: "Teacher Parent child", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId },
  })
  await db.enrollment.create({ data: { studentId: child.id, classRoomId: s.classRoomId, academicYearId: s.yearId } })
  teacherChildId = child.id
  const guardian = await db.guardian.create({ data: { userId: teacherParentUserId, fullName: "Teacher Parent guardian", phone: "+967-TP", email: "tp@test.local" } })
  await db.studentGuardian.create({ data: { studentId: child.id, guardianId: guardian.id, isPrimary: true } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const PHONE = "+967-ZZOTHERFAMILY" // the other guardian's phone (fixtures use +967-<tag>)
const REASON = "Recorded on the link only"
const INVOICE = "INV-"

/** The 13 roles and what the STUDENT PAGE may carry for the other family's child. */
const PAGE_TABLE: Record<string, { phone: boolean; invoice: boolean; reason: boolean; forbidden: boolean }> = {
  SUPER_ADMIN: { phone: true, invoice: true, reason: true, forbidden: false },
  SCHOOL_ADMIN: { phone: true, invoice: true, reason: true, forbidden: false },
  PRINCIPAL: { phone: true, invoice: false, reason: false, forbidden: false },
  ACADEMIC_MANAGER: { phone: true, invoice: false, reason: false, forbidden: false },
  TEACHER: { phone: true, invoice: false, reason: false, forbidden: false }, // own class only
  STUDENT: { phone: false, invoice: false, reason: false, forbidden: true },
  PARENT: { phone: false, invoice: false, reason: false, forbidden: true }, // another family's child
  ACCOUNTANT: { phone: true, invoice: true, reason: false, forbidden: false },
  ADMISSION_OFFICER: { phone: true, invoice: false, reason: true, forbidden: false },
  HR_MANAGER: { phone: false, invoice: false, reason: false, forbidden: true },
  LIBRARIAN: { phone: false, invoice: false, reason: false, forbidden: false },
  HEALTH_OFFICER: { phone: false, invoice: false, reason: false, forbidden: false },
  IT_SUPPORT: { phone: false, invoice: false, reason: false, forbidden: true },
}

describe("S6.1 — the student page itself decides, before it reads", () => {
  it.each(Object.keys(PAGE_TABLE))("the page for a %s carries only what that role gets", async (role) => {
    const expected = PAGE_TABLE[role]
    if (role === "STUDENT") await signInAs("STUDENT", s.own.studentUserId)
    else if (role === "PARENT") await signInAs("PARENT", s.own.parentUserId)
    else if (role === "TEACHER") await signInAs("TEACHER", s.teacherA.userId)
    else await signInAs(role)

    const other = serialize(await StudentPage({ params: Promise.resolve({ id: s.other.studentId }) }))
    const oneB = serialize(await StudentPage({ params: Promise.resolve({ id: otherClassStudentId }) }))

    expect([`${role} page answers`, other.length > 0]).toEqual([`${role} page answers`, true])
    if (expected.forbidden) {
      expect([`${role} is sent away with no data`, other.includes("ForbiddenScreen")]).toEqual([`${role} is sent away with no data`, true])
      expect([`${role} page leaks nothing`, other.includes(PHONE) || other.includes(INVOICE) || other.includes(REASON)]).toEqual([`${role} page leaks nothing`, false])
    } else {
      expect([`${role} page opens`, other.includes("ForbiddenScreen")]).toEqual([`${role} page opens`, false])
      expect([`${role} sees the guardian phone`, other.includes(PHONE)]).toEqual([`${role} sees the guardian phone`, expected.phone])
      expect([`${role} sees an invoice number`, other.includes(INVOICE)]).toEqual([`${role} sees an invoice number`, expected.invoice])
      expect([`${role} sees the block reason`, other.includes(REASON)]).toEqual([`${role} sees the block reason`, expected.reason])
    }
    // The other-class pupil has no guardian at all: nobody may see a phone here.
    expect(["the other-class page carries no guardian phone", oneB.includes(PHONE)]).toEqual(["the other-class page carries no guardian phone", false])
    const oneBInvoice = expected.invoice && role !== "TEACHER"
    expect([`${role} sees the other-class invoice`, oneB.includes("INV-1B")]).toEqual([`${role} sees the other-class invoice`, oneBInvoice])
  })
})

describe("S6.3 — GET students/[id] names the fields each viewer gets", () => {
  it("a librarian gets id, number, names, class, photo — nothing else", async () => {
    await signInAs("LIBRARIAN")
    const res = await call(studentGET, "/x", { params: { id: s.other.studentId } })
    expect(res.status).toBe(200)
    expect(res.data.studentNo).toBeDefined()
    expect(res.data.fullName).toBeDefined()
    expect(res.data.currentClass).toBeDefined()
    expect(res.data.photoUrl).toBeDefined()
    for (const gone of ["dateOfBirth", "gender", "address", "nationality", "notes", "previousSchool", "leavingReason", "guardians", "invoices"]) {
      expect([`librarian has no ${gone}`, res.data[gone]]).toEqual([`librarian has no ${gone}`, undefined])
    }
  })

  it("a health officer adds birth date and gender — still no notes or leaving fields", async () => {
    await signInAs("HEALTH_OFFICER")
    const res = await call(studentGET, "/x", { params: { id: s.other.studentId } })
    expect(res.status).toBe(200)
    expect(res.data.dateOfBirth).toBeDefined()
    expect(res.data.gender).toBeDefined()
    for (const gone of ["notes", "leavingReason", "leavingNote", "leftAt", "address", "nationality", "guardians", "invoices"]) {
      expect([`health officer has no ${gone}`, res.data[gone]]).toEqual([`health officer has no ${gone}`, undefined])
    }
  })

  it("an accountant adds the main guardian's name and phone and the invoices", async () => {
    await signInAs("ACCOUNTANT")
    const res = await call(studentGET, "/x", { params: { id: s.other.studentId } })
    expect(res.status).toBe(200)
    const guardians = res.data.guardians as { phone: string; email: string | null }[]
    expect(guardians).toHaveLength(1)
    expect(guardians[0].phone).not.toBeNull()
    expect(guardians[0].email).toBeNull()
    expect(Array.isArray(res.data.invoices)).toBe(true)
    for (const gone of ["dateOfBirth", "notes", "leavingReason", "address"]) {
      expect([`accountant has no ${gone}`, res.data[gone]]).toEqual([`accountant has no ${gone}`, undefined])
    }
  })

  it("address, nationality, notes and the leaving fields are for students:update, the principal and the academic manager", async () => {
    await signInAs("SCHOOL_ADMIN")
    const full = await call(studentGET, "/x", { params: { id: s.other.studentId } })
    expect(full.data.notes).toBeDefined()
    expect(full.data.address).toBeDefined()
    expect(full.data.nationality).toBeDefined()
    expect(full.data.leavingReason).toBeDefined()
    for (const role of ["PRINCIPAL", "ACADEMIC_MANAGER"] as const) {
      await signInAs(role)
      const res = await call(studentGET, "/x", { params: { id: s.other.studentId } })
      expect(res.status).toBe(200)
      expect([`${role} sees the private details`, res.data.address !== undefined && res.data.nationality !== undefined]).toEqual([`${role} sees the private details`, true])
      expect([`${role} sees the leaving fields`, res.data.leavingReason !== undefined]).toEqual([`${role} sees the leaving fields`, true])
      expect([`${role} has no invoices`, res.data.invoices]).toEqual([`${role} has no invoices`, undefined])
    }
  })

  it("a teacher of the class gets birth date, gender and guardians — no leaving fields or notes", async () => {
    await signInAs("TEACHER", s.teacherA.userId)
    const res = await call(studentGET, "/x", { params: { id: s.other.studentId } })
    expect(res.status).toBe(200)
    expect(res.data.dateOfBirth).toBeDefined()
    expect(res.data.gender).toBeDefined()
    expect(Array.isArray(res.data.guardians)).toBe(true)
    for (const gone of ["notes", "leavingReason", "leavingNote", "leftAt", "address", "nationality", "previousSchool", "invoices"]) {
      expect([`teacher has no ${gone}`, res.data[gone]]).toEqual([`teacher has no ${gone}`, undefined])
    }
  })

  it("the child's own family keeps what it gets today, except notes and the leaving fields", async () => {
    await signInAs("PARENT", s.own.parentUserId)
    const res = await call(studentGET, "/x", { params: { id: s.own.studentId } })
    expect(res.status).toBe(200)
    expect(res.data.dateOfBirth).toBeDefined()
    expect(res.data.address).toBeDefined()
    expect(res.data.nationality).toBeDefined()
    expect(Array.isArray(res.data.invoices)).toBe(true)
    expect(res.data.guardians).toHaveLength(1) // the main guardian, as today
    for (const gone of ["notes", "leavingReason", "leavingNote", "leftAt"]) {
      expect([`the family has no ${gone}`, res.data[gone]]).toEqual([`the family has no ${gone}`, undefined])
    }
  })

  it("the child's own student account is refused by this route, as today", async () => {
    // The STUDENT role holds no students:read, so the family reads through
    // portal/summary; "keeps what it gets today" for the student = the same
    // refusal. The S6.3 family rule names the PARENT (guardian) viewer.
    await signInAs("STUDENT", s.own.studentUserId)
    const res = await call(studentGET, "/x", { params: { id: s.own.studentId } })
    expect(["the student's own record via this route", res.status]).toEqual(["the student's own record via this route", 403])
  })
})

describe("S6.4 — a teacher who is also a parent keeps the family view for their own child only", () => {
  it("GET students/[id] of a class pupil carries no invoices for the teacher-parent", async () => {
    await signInAs("PARENT", teacherParentUserId) // TEACHER + PARENT on one account
    const res = await call(studentGET, "/x", { params: { id: neutralClassStudentId } })
    expect(res.status).toBe(200)
    expect(["no invoices for a class pupil", res.data.invoices]).toEqual(["no invoices for a class pupil", undefined])
    expect(["guardians still come with the class pupil", Array.isArray(res.data.guardians)]).toEqual(["guardians still come with the class pupil", true])
    const own = await call(studentGET, "/x", { params: { id: teacherChildId } })
    expect(["the own child keeps its invoices", Array.isArray(own.data.invoices)]).toEqual(["the own child keeps its invoices", true])
  })

  it("the students list carries no guardian phone for the teacher-parent's class pupils", async () => {
    await signInAs("PARENT", teacherParentUserId)
    const res = await call(studentListGET, `/x?classRoomId=${s.classRoomId}&pageSize=100`)
    expect(res.status).toBe(200)
    const items = res.data.items as { id: string; guardianPhone: string | null }[]
    const neutral = items.find((i) => i.id === neutralClassStudentId)
    expect(["no guardian phone for a class pupil", neutral?.guardianPhone]).toEqual(["no guardian phone for a class pupil", null])
    const own = items.find((i) => i.id === teacherChildId)
    expect(["the own child keeps the guardian phone", own?.guardianPhone]).toEqual(["the own child keeps the guardian phone", "+967-TP"])
  })

  it("the finance invoice list stays the own child's only", async () => {
    await signInAs("PARENT", teacherParentUserId)
    const res = await call(financeGET, "/x?kind=invoices&pageSize=100")
    expect(res.status).toBe(200)
    const items = res.data.items as { studentId: string }[]
    expect(["every invoice row belongs to the own child", items.every((i) => i.studentId === teacherChildId)]).toEqual(["every invoice row belongs to the own child", true])
  })
})

void teacherChildId
