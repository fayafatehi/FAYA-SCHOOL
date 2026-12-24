import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { db } from "@/lib/prisma"
import { verifyPassword } from "@/lib/auth/password"
import { GET, POST } from "@/app/api/v1/invitations/route"
import { PATCH } from "@/app/api/v1/invitations/[id]/route"
import { POST as ACCEPT } from "@/app/api/v1/invitations/accept/route"
import { GET as STUDENT } from "@/app/api/v1/students/[id]/route"
import { openInvitation } from "@/lib/invitations"

jest.mock("next/headers", () => headersMock)
jest.setTimeout(60_000)

const PASSWORD = "chosen-by-me-7"
let s: TestSchool
let admin: string
let count = 0

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  admin = await signInAs("SCHOOL_ADMIN")
  for (const key of ["LIBRARIAN", "SUPER_ADMIN"]) await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
})
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})
beforeEach(() => signInAs("SCHOOL_ADMIN", admin))

const as = (role: string, id?: string) => signInAs(role, id)
const n = () => ++count

const newStudent = async () => {
  const no = n()
  return db.student.create({ data: { schoolId: s.schoolId, studentNo: `S${no}`, fullName: `New child ${no}`, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId } })
}
const newParentOf = async (studentId: string) => {
  const guardian = await db.guardian.create({ data: { fullName: `New parent ${n()}`, phone: "1", students: { create: { studentId } } } })
  return guardian.id
}
const newEmployee = (isTeacher: boolean) =>
  db.employee.create({ data: { schoolId: s.schoolId, employeeNo: `N${n()}`, fullName: "New colleague", position: "P", hireDate: DAY, isTeacher } })

const invite = (kind: string, recordId: string, roleKey?: string) => call(POST, "/api/v1/invitations", { method: "POST", body: { kind, recordId, roleKey } })
const tokenOf = (made: { data: { path: string } }) => made.data.path.replace("/invite/", "")
const accept = (token: string, over: object = {}) => {
  return call(ACCEPT, "/api/v1/invitations/accept", { method: "POST", body: { token, email: `Person${n()}@Example.com`, password: PASSWORD, ...over } })
}
const acceptWithMyLogin = (token: string) => call(ACCEPT, "/api/v1/invitations/accept", { method: "POST", body: { token, useMyLogin: true } })
const decide = (id: string, action: string) => call(PATCH, `/api/v1/invitations/${id}`, { method: "PATCH", body: { action }, params: { id } })
const rolesOf = async (userId: string) => (await db.userRole.findMany({ where: { userId }, include: { role: true } })).map((r) => r.role.key).sort()
const opensChild = async (studentId: string) => (await call(STUDENT, `/api/v1/students/${studentId}`, { params: { id: studentId } })).status

describe("a student", () => {
  it("gets a login of their own, linked to their record, with a link that works once", async () => {
    const student = await newStudent()
    const made = await invite("STUDENT", student.id)
    expect(made.status).toBe(201)
    const token = tokenOf(made)
    expect(await openInvitation(token)).toMatchObject({ kind: "STUDENT", fullName: student.fullName })

    signOut()
    const results = await Promise.all([accept(token), accept(token)])
    expect(results.map((r) => r.status).sort()).toEqual([201, 410])
    const linked = await db.student.findUniqueOrThrow({ where: { id: student.id }, include: { user: true } })
    expect(linked.user?.fullName).toBe(student.fullName)
    expect(linked.user?.email).toMatch(/^person\d+@example\.com$/)
    expect(await verifyPassword(PASSWORD, linked.user!.passwordHash)).toBe(true)
    expect(await rolesOf(linked.userId!)).toEqual(["STUDENT"])
    expect((await accept(token)).status).toBe(410)
    expect(await openInvitation(token)).toBeNull()
    expect(await db.notification.count({ where: { userId: admin } })).toBeGreaterThan(0)

    await as("SCHOOL_ADMIN", admin)
    expect((await invite("STUDENT", student.id)).error.code).toBe("ALREADY_LINKED")
  })

  it("cannot be linked to a login that someone already has", async () => {
    const student = await newStudent()
    const token = tokenOf(await invite("STUDENT", student.id))
    await as("TEACHER")
    expect((await acceptWithMyLogin(token)).error.code).toBe("NEW_LOGIN_ONLY")
    expect(await openInvitation(token)).not.toBeNull()
  })
})

describe("a link", () => {
  it("is stored only as a hash", async () => {
    const token = tokenOf(await invite("STUDENT", (await newStudent()).id))
    expect(token.length).toBeGreaterThanOrEqual(43)
    expect(JSON.stringify(await db.invitation.findMany())).not.toContain(token)
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain(token)
  })

  it("stops working after its last day, when replaced, when withdrawn and when its maker has left", async () => {
    const old = tokenOf(await invite("STUDENT", (await newStudent()).id))
    await db.invitation.updateMany({ where: { status: "PENDING" }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await accept(old)).status).toBe(410)

    const student = await newStudent()
    const first = tokenOf(await invite("STUDENT", student.id))
    const second = await invite("STUDENT", student.id)
    expect((await accept(first)).status).toBe(410)
    expect((await decide(second.data.id, "REVOKE")).status).toBe(200)
    expect((await accept(tokenOf(second))).status).toBe(410)

    const third = tokenOf(await invite("STUDENT", student.id))
    await db.user.update({ where: { id: admin }, data: { isActive: false } })
    expect((await accept(third)).status).toBe(410)
    await db.user.update({ where: { id: admin }, data: { isActive: true } })
    expect(await db.student.findUniqueOrThrow({ where: { id: student.id } })).toMatchObject({ userId: null })
  })

  it("refuses a weak password and an email that already has a login, and can then still be used", async () => {
    const token = tokenOf(await invite("STUDENT", (await newStudent()).id))
    expect((await accept(token, { password: "short1" })).status).toBe(422)
    const taken = (await db.user.findUniqueOrThrow({ where: { id: admin } })).email
    expect((await accept(token, { email: taken })).error.code).toBe("EMAIL_IN_USE")
    expect((await accept(token)).status).toBe(201)
  })
})

describe("a parent", () => {
  it("sees nothing until staff approve, then sees that child only", async () => {
    const child = await newStudent()
    const guardianId = await newParentOf(child.id)
    const made = await invite("GUARDIAN", guardianId)
    signOut()
    expect((await accept(tokenOf(made))).data).toEqual({ waiting: true })
    const { acceptedById } = await db.invitation.findUniqueOrThrow({ where: { id: made.data.id } })
    const parent = acceptedById!

    await as("PARENT", parent)
    expect(await opensChild(child.id)).not.toBe(200)
    expect((await decide(made.data.id, "APPROVE")).status).toBe(404) // nobody approves themselves
    expect((await db.guardian.findUniqueOrThrow({ where: { id: guardianId } })).userId).toBeNull()

    await as("SCHOOL_ADMIN", admin)
    expect((await invite("GUARDIAN", guardianId)).error.code).toBe("AWAITING_APPROVAL")
    const listed = (await call(GET, "/api/v1/invitations")).data.items.find((i: { id: string }) => i.id === made.data.id)
    expect(listed).toMatchObject({ status: "AWAITING_APPROVAL", children: [{ fullName: child.fullName }], login: { isNew: true, children: [] } })
    expect((await decide(made.data.id, "APPROVE")).status).toBe(200)
    expect((await decide(made.data.id, "DECLINE")).error.code).toBe("ALREADY_DECIDED")

    await as("PARENT", parent)
    expect(await opensChild(child.id)).toBe(200)
    expect(await opensChild(s.other.studentId)).not.toBe(200)
  })

  it("who already follows one child gets the second child on the same login", async () => {
    const child = await newStudent()
    const second = await newParentOf(child.id)
    const made = await invite("GUARDIAN", second)
    await as("PARENT", s.own.parentUserId)
    expect((await acceptWithMyLogin(tokenOf(made))).status).toBe(201)
    expect(await opensChild(child.id)).not.toBe(200)

    await as("SCHOOL_ADMIN", admin)
    expect((await decide(made.data.id, "APPROVE")).status).toBe(200)
    await as("PARENT", s.own.parentUserId)
    expect(await opensChild(child.id)).toBe(200)
    expect(await opensChild(s.own.studentId)).toBe(200)
    expect(await db.guardian.findUnique({ where: { id: second } })).not.toBeNull()
  })

  it("who is declined keeps no access, and a new link can be made", async () => {
    const child = await newStudent()
    const guardianId = await newParentOf(child.id)
    const made = await invite("GUARDIAN", guardianId)
    await accept(tokenOf(made))
    expect((await decide(made.data.id, "DECLINE")).status).toBe(200)
    const inv = await db.invitation.findUniqueOrThrow({ where: { id: made.data.id } })
    expect((await db.user.findUniqueOrThrow({ where: { id: inv.acceptedById! } })).isActive).toBe(false)
    expect((await invite("GUARDIAN", guardianId)).status).toBe(201)
  })

  it("who is declined with a login they had before keeps that login", async () => {
    const made = await invite("GUARDIAN", await newParentOf((await newStudent()).id))
    await as("TEACHER", s.teacherB.userId)
    await acceptWithMyLogin(tokenOf(made))
    await as("SCHOOL_ADMIN", admin)
    await decide(made.data.id, "DECLINE")
    expect((await db.user.findUniqueOrThrow({ where: { id: s.teacherB.userId } })).isActive).toBe(true)
    expect(await rolesOf(s.teacherB.userId)).toEqual(["TEACHER"])
  })
})

describe("an employee", () => {
  it("who teaches becomes a teacher, whatever role was asked for", async () => {
    const employee = await newEmployee(true)
    await accept(tokenOf(await invite("EMPLOYEE", employee.id, "SUPER_ADMIN")))
    const { userId } = await db.employee.findUniqueOrThrow({ where: { id: employee.id } })
    expect(await rolesOf(userId!)).toEqual(["TEACHER"])
  })

  it("who does not teach gets a role no stronger than the inviter's", async () => {
    const employee = await newEmployee(false)
    for (const role of [undefined, "SUPER_ADMIN", "TEACHER", "STUDENT", "NO_SUCH_ROLE"]) {
      expect((await invite("EMPLOYEE", employee.id, role)).error?.code).toBe("ROLE_NOT_ALLOWED")
    }
    const token = tokenOf(await invite("EMPLOYEE", employee.id, "LIBRARIAN"))
    expect((await acceptWithMyLogin(token)).error.code).toBe("OWN_INVITATION")
    const login = await as("ACCOUNTANT")
    expect((await acceptWithMyLogin(token)).status).toBe(201)
    expect((await db.employee.findUniqueOrThrow({ where: { id: employee.id } })).userId).toBe(login)
    expect(await rolesOf(login)).toEqual(["ACCOUNTANT", "LIBRARIAN"])

    await as("SCHOOL_ADMIN", admin)
    const another = tokenOf(await invite("EMPLOYEE", (await newEmployee(false)).id, "LIBRARIAN"))
    await as("ACCOUNTANT", login)
    expect((await acceptWithMyLogin(another)).error.code).toBe("LOGIN_TAKEN")
  })
})

it("only the right staff make, see and decide invitations", async () => {
  const student = await newStudent()
  const guardianId = await newParentOf(student.id)
  const employee = await newEmployee(true)
  const open = await invite("STUDENT", student.id)
  for (const role of ["STUDENT", "PARENT", "TEACHER", "ACCOUNTANT", "HR_MANAGER", "IT_SUPPORT"]) {
    await as(role)
    expect([role, (await invite("STUDENT", student.id)).status, (await invite("GUARDIAN", guardianId)).status, (await invite("EMPLOYEE", employee.id)).status]).toEqual([role, 403, 403, 403])
    expect([role, (await call(GET, "/api/v1/invitations")).status, (await decide(open.data.id, "REVOKE")).status]).toEqual([role, 403, 404])
  }
  await as("ADMISSION_OFFICER")
  expect((await invite("GUARDIAN", guardianId)).status).toBe(201)
  expect((await invite("EMPLOYEE", employee.id)).status).toBe(403)
  signOut()
  expect((await invite("STUDENT", student.id)).status).toBe(401)
  await as("SCHOOL_ADMIN", admin)
  await db.student.update({ where: { id: student.id }, data: { status: "WITHDRAWN" } })
  expect((await invite("STUDENT", student.id)).error.code).toBe("NOT_ACTIVE")
})
