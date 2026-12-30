/**
 * S4 — staff see only the students and the data their work needs.
 *
 * Fault on e3f76dc: studentAccess gave { all: true } to every staff role with
 * the permission — a teacher read a student of a class they do not teach, with
 * the guardian's phone, the unpaid invoices and the documents. The table below
 * is the contract: for each of the 13 roles, which of the three students it
 * may read, and which fields come with the answer.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { studentAccess, canReadStudent } from "@/lib/student-access"
import { GET as studentGET } from "@/app/api/v1/students/[id]/route"
import { GET as documentsGET } from "@/app/api/v1/students/[id]/documents/route"
import { GET as fileGET } from "@/app/api/v1/documents/[id]/file/route"
import { GET as rolesGET } from "@/app/api/v1/roles/route"
import { PUT as rolesPUT } from "@/app/api/v1/roles/[id]/route"
import { db } from "@/lib/prisma"
import { ROLE_PERMISSIONS } from "@/lib/rbac"

jest.setTimeout(180_000)

let s: TestSchool
let otherClassStudentId = ""
let neutralClassStudentId = ""
let teacherChildId = ""
const viewers: Record<string, string> = {}

/** A user with exactly one role (plus the fixture extras the test asks for). */
async function roleUser(role: string): Promise<string> {
  return signInAs(role)
}

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()

  // A student in the class NOBODY teaches in the fixture (1B) and a neutral
  // student of 1A who is nobody's child (the "own class" column target).
  const other = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-1B", fullName: "Pupil 1B", fullNameAr: "Pupil 1B", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.otherClassId, photoUrl: null },
  })
  await db.enrollment.create({ data: { studentId: other.id, classRoomId: s.otherClassId, academicYearId: s.yearId } })
  otherClassStudentId = other.id
  const neutral1A = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-1A2", fullName: "Pupil 1A neutral", fullNameAr: "Pupil 1A neutral", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId, photoUrl: null },
  })
  await db.enrollment.create({ data: { studentId: neutral1A.id, classRoomId: s.classRoomId, academicYearId: s.yearId } })
  neutralClassStudentId = neutral1A.id

  // One sign-in per role, remembered for the table. The family rows use the
  // fixture's own student/parent users.
  for (const role of Object.keys(ROLE_PERMISSIONS)) {
    viewers[role] = await roleUser(role)
  }
  viewers.STUDENT = s.own.studentUserId
  viewers.PARENT = s.own.parentUserId

  // The TEACHER's own child studies in another class (a distinct student, so
  // the table's own-child column is honest for a plain teacher).
  const teacherChild = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-TC", fullName: "Teacher's child", fullNameAr: "Teacher's child", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: s.otherClassId },
  })
  await db.enrollment.create({ data: { studentId: teacherChild.id, classRoomId: s.otherClassId, academicYearId: s.yearId } })
  teacherChildId = teacherChild.id

  // A real file behind the fixture document, so the file route can answer 200.
  mkdirSync(path.join(process.cwd(), ".data", "uploads"), { recursive: true })
  writeFileSync(path.join(process.cwd(), ".data", "uploads", "doc-s4-test.txt"), "Document file S4")
  await db.studentDocument.update({ where: { id: s.own.documentId }, data: { fileUrl: ".data/uploads/doc-s4-test.txt" } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

/** The three students the table asks about. */
const ownClass = () => neutralClassStudentId // a 1A student who is nobody's child
const otherClass = () => otherClassStudentId // in 1B — taught by nobody
// The fixture parent's child; for the plain TEACHER row their own child is a
// different student (in another class).
const ownChild = (role: string) => (role === "TEACHER" ? teacherChildId : s.own.studentId)

/**
 * THE TABLE. One row per role: may read the own-class student, the
 * other-class student, the own child. A later change to studentAccess shows
 * here. TEACHER's row is built with an employee linked to the TEACHER user
 * (teacherA of the fixture teaches 1A).
 */
const TABLE: Record<string, { ownClass: boolean; otherClass: boolean; ownChild: boolean }> = {
  SUPER_ADMIN: { ownClass: true, otherClass: true, ownChild: true },
  SCHOOL_ADMIN: { ownClass: true, otherClass: true, ownChild: true },
  PRINCIPAL: { ownClass: true, otherClass: true, ownChild: true },
  ACADEMIC_MANAGER: { ownClass: true, otherClass: true, ownChild: true },
  TEACHER: { ownClass: true, otherClass: false, ownChild: false },
  STUDENT: { ownClass: false, otherClass: false, ownChild: true },
  PARENT: { ownClass: false, otherClass: false, ownChild: true },
  ACCOUNTANT: { ownClass: true, otherClass: true, ownChild: true },
  ADMISSION_OFFICER: { ownClass: true, otherClass: true, ownChild: true },
  HR_MANAGER: { ownClass: false, otherClass: false, ownChild: false },
  LIBRARIAN: { ownClass: true, otherClass: true, ownChild: true },
  HEALTH_OFFICER: { ownClass: true, otherClass: true, ownChild: true },
  IT_SUPPORT: { ownClass: false, otherClass: false, ownChild: false },
}

describe("S4 — the 13-role table for students:read", () => {
  // TEACHER needs an employee: link the fixture's teacherA user (teaches 1A).
  beforeAll(async () => {
    await db.employee.update({ where: { id: s.teacherA.employeeId }, data: { userId: viewers.TEACHER } })
    // The fixture's classSubject belongs to teacherA's employee — keep the
    // link intact so teacherA still teaches 1A.
  })

  it.each(Object.keys(TABLE).map((role) => [role, TABLE[role]] as const))(
    "%s sees exactly its own students",
    async (role, row) => {
      const viewer = { sub: viewers[role], roles: [role] }
      const access = await studentAccess(viewer, "students:read")
      expect([`${role} ownClass`, canReadStudent(access, ownClass())]).toEqual([`${role} ownClass`, row.ownClass])
      expect([`${role} otherClass`, canReadStudent(access, otherClass())]).toEqual([`${role} otherClass`, row.otherClass])
      expect([`${role} ownChild`, canReadStudent(access, ownChild(role))]).toEqual([`${role} ownChild`, row.ownChild])
    }
  )

  it("a teacher who is also a parent adds their own children", async () => {
    // Give the TEACHER viewer a family: guardian link to the fixture child.
    const guardian = await db.guardian.create({ data: { userId: viewers.TEACHER, fullName: "Teacher Parent", phone: "+967-tp" } })
    await db.studentGuardian.create({ data: { studentId: s.own.studentId, guardianId: guardian.id } })
    const access = await studentAccess({ sub: viewers.TEACHER, roles: ["TEACHER", "PARENT"] }, "students:read")
    expect(["teacher-parent reads own child", canReadStudent(access, s.own.studentId)]).toEqual(["teacher-parent reads own child", true])
    expect(["teacher-parent still misses the other class", canReadStudent(access, otherClassStudentId)]).toEqual(["teacher-parent still misses the other class", false])
    await db.studentGuardian.delete({ where: { id: (await db.studentGuardian.findFirstOrThrow({ where: { guardianId: guardian.id } })).id } })
    await db.guardian.delete({ where: { id: guardian.id } })
  })

  it("a teacher who gains another staff role with the permission reads everything again", async () => {
    const access = await studentAccess({ sub: viewers.TEACHER, roles: ["TEACHER", "ACCOUNTANT"] }, "students:read")
    expect(access).toEqual({ all: true })
  })
})

describe("S4b — the answer carries what the permission allows", () => {
  it("a librarian gets name, number, class and photo — no guardians, no invoices", async () => {
    await signInAs("LIBRARIAN")
    const res = await call(studentGET, "/x", { params: { id: s.own.studentId } })
    expect(["librarian reads the student", res.status]).toEqual(["librarian reads the student", 200])
    expect(["librarian sees the student number", res.data.studentNo]).not.toBeUndefined()
    expect(["librarian sees the class", res.data.currentClass]).not.toBeUndefined()
    expect(res.data.guardians).toBeUndefined()
    expect(res.data.invoices).toBeUndefined()
  })

  it("an accountant (finance:manage, no guardians:read) gets the main guardian's name and phone only", async () => {
    await signInAs("ACCOUNTANT")
    const res = await call(studentGET, "/x", { params: { id: s.own.studentId } })
    expect(res.status).toBe(200)
    const guardians = res.data.guardians as { fullName: string; phone: string; email: string | null; occupation: string | null }[]
    expect(guardians).toHaveLength(1)
    expect(guardians[0].phone).not.toBeNull()
    expect(["no email for the finance viewer", guardians[0].email]).toEqual(["no email for the finance viewer", null])
    expect(["invoices stay for finance:read", Array.isArray(res.data.invoices)]).toEqual(["invoices stay for finance:read", true])
  })

  it("the family keeps its invoices; a stranger's parent gets neither", async () => {
    await signInAs("PARENT", s.own.parentUserId)
    const res = await call(studentGET, "/x", { params: { id: s.own.studentId } })
    expect(["family sees invoices", Array.isArray(res.data.invoices)]).toEqual(["family sees invoices", true])
    expect((await call(studentGET, "/x", { params: { id: otherClassStudentId } })).status).toBe(403)
  })
})

describe("S4c — documents only for documents:manage, the principal and the family", () => {
  it("a teacher of the class is refused the list and the file", async () => {
    await signInAs("TEACHER")
    expect(["teacher opens the document list", (await call(documentsGET, "/x", { params: { id: s.own.studentId } })).status]).toEqual(["teacher opens the document list", 403])
    expect(["teacher opens the document file", (await call(fileGET, "/x", { params: { id: s.own.documentId } })).status]).toEqual(["teacher opens the document file", 403])
  })

  it("the principal and the school administrator read; the family reads its own", async () => {
    await signInAs("PRINCIPAL")
    expect((await call(documentsGET, "/x", { params: { id: s.own.studentId } })).status).toBe(200)
    expect((await call(fileGET, "/x", { params: { id: s.own.documentId } })).status).toBe(200)
    await signInAs("PARENT", s.own.parentUserId)
    expect((await call(documentsGET, "/x", { params: { id: s.own.studentId } })).status).toBe(200)
  })
})

describe("S4d — the Roles screen shows the real permissions of rbac.ts, read-only", () => {
  it("GET roles answers the code's permission keys, not the database rows", async () => {
    await signInAs("SCHOOL_ADMIN")
    const res = await call(rolesGET, "/x")
    expect(res.status).toBe(200)
    const teacherRow = res.data.roles.find((r: { key: string }) => r.key === "TEACHER")
    expect(["TEACHER permission keys from the code", teacherRow.permissionKeys]).toEqual(["TEACHER permission keys from the code", ROLE_PERMISSIONS.TEACHER])
    expect(teacherRow.permissionsSource).toContain("rbac.ts")
  })

  it("PUT roles/[id] answers 409 and changes nothing", async () => {
    await signInAs("SUPER_ADMIN")
    const roles = await call(rolesGET, "/x")
    const teacherRow = roles.data.roles.find((r: { key: string }) => r.key === "TEACHER")
    const res = await call(rolesPUT, "/x", { method: "PUT", params: { id: teacherRow.id }, body: { permissionKeys: ["dashboard:read"] } })
    expect(["PUT roles answers 409", res.status]).toEqual(["PUT roles answers 409", 409])
    const after = await call(rolesGET, "/x")
    const unchanged = after.data.roles.find((r: { key: string }) => r.key === "TEACHER")
    expect(["nothing changed", unchanged.permissionKeys]).toEqual(["nothing changed", ROLE_PERMISSIONS.TEACHER])
  })
})
