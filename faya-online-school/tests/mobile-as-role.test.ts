/**
 * M5: ?as=parent / ?as=student on GET /portal/summary and GET /messages/contacts.
 *
 * Fails on the old code: the routes ignored the parameter entirely, so a
 * teacher who is also a parent always got the teacher view (no children, no
 * way to read the parent view) and ?as=parent was never 403-guarded.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs, withSession } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { signSession } from "@/lib/auth/session"
import { GET as summaryGET } from "@/app/api/v1/portal/summary/route"
import { GET as contactsGET } from "@/app/api/v1/messages/contacts/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const FUTURE = new Date(Date.now() + 30 * 86_400_000)

let teacherParentUserId: string
let teacherOnlyUserId: string
let parentOnlyUserId: string
let studentOnlyUserId: string

const summary = (suffix = "") => {
  const req = new Request(new URL(`/api/v1/portal/summary${suffix}`, "http://localhost:3000"))
  return respond(summaryGET, req)
}
const contacts = (suffix = "") => {
  const req = new Request(new URL(`/api/v1/messages/contacts${suffix}`, "http://localhost:3000"))
  return respond(contactsGET, req)
}

async function respond(handler: (req: Request, ctx: unknown) => Promise<Response>, req: Request) {
  const res = await handler(req, { params: Promise.resolve({}) as Promise<never> })
  const text = await res.text()
  return { status: res.status, data: text.startsWith("{") ? JSON.parse(text).data : undefined }
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "AS school", nameAr: "مدرسة", code: "AS" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: FUTURE, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "5A", nameAr: "5أ" } })
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "S", name: "Science", nameAr: "علوم" } })
  const cs = await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject.id } })

  // A teacher who is ALSO a parent of a student in their own class.
  teacherParentUserId = await signInAs("TEACHER")
  const teacherParentEmployee = await db.employee.create({ data: { schoolId: school.id, userId: teacherParentUserId, employeeNo: "E-TP", fullName: "Teacher Parent", position: "Teacher", hireDate: DAY, isTeacher: true } })
  await db.classSubject.update({ where: { id: cs.id }, data: { teacherId: teacherParentEmployee.id } })
  await db.classRoom.update({ where: { id: room.id }, data: { homeroomTeacherId: teacherParentEmployee.id } })
  const parentRole = await db.role.upsert({ where: { key: "PARENT" }, update: {}, create: { key: "PARENT", name: "PARENT", nameAr: "PARENT" } })
  await db.userRole.create({ data: { userId: teacherParentUserId, roleId: parentRole.id } })
  studentOnlyUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId: school.id, userId: studentOnlyUserId, studentNo: "NO-AS", fullName: "Child Of Teacher", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: year.id, status: "ACTIVE" } })
  const guardian = await db.guardian.create({ data: { userId: teacherParentUserId, fullName: "Teacher Parent", phone: "+967700000001" } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })

  teacherOnlyUserId = await signInAs("TEACHER")
  await db.employee.create({ data: { schoolId: school.id, userId: teacherOnlyUserId, employeeNo: "E-T", fullName: "Teacher Only", position: "Teacher", hireDate: DAY, isTeacher: true } })
  parentOnlyUserId = await signInAs("PARENT")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

/** Signs a real multi-role session and runs fn with it. */
async function withRoles(userId: string, roles: string[], fn: () => Promise<void>): Promise<void> {
  const session = await signSession({ sub: userId, email: "", name: "roles-test", locale: "en", roles, perms: [] })
  await withSession(session, fn)
}

const teacherParent = (fn: () => Promise<void>) => withRoles(teacherParentUserId, ["TEACHER", "PARENT"], fn)

describe("portal/summary ?as=", () => {
  it("a teacher-parent gets the teacher view without the parameter (unchanged)", async () => {
    await teacherParent(async () => {
      const res = await summary()
      expect(res.status).toBe(200)
      expect((res.data as { classes?: unknown[] }).classes).toBeDefined()
      expect((res.data as { role?: string }).role).not.toBe("PARENT")
    })
  })

  it("a teacher-parent can read the parent view with ?as=parent (children appear)", async () => {
    await teacherParent(async () => {
      const res = await summary("?as=parent")
      expect(res.status).toBe(200)
      const data = res.data as { role?: string; children?: Array<{ studentId: string }> }
      expect(data.role).toBe("PARENT")
      expect(data.children?.length).toBeGreaterThan(0)
    })
  })

  it("refuses ?as=student without the student role (403)", async () => {
    await teacherParent(async () => {
      const res = await summary("?as=student")
      expect(res.status).toBe(403)
    })
  })

  it("refuses ?as=parent for a plain teacher and ?as=student for a plain parent (403)", async () => {
    await withRoles(teacherOnlyUserId, ["TEACHER"], async () => {
      const teacherRes = await summary("?as=parent")
      expect(teacherRes.status).toBe(403)
    })

    await withRoles(parentOnlyUserId, ["PARENT"], async () => {
      const parentRes = await summary("?as=student")
      expect(parentRes.status).toBe(403)
      const parentSelf = await summary("?as=parent")
      expect(parentSelf.status).toBe(200)
      expect((parentSelf.data as { role?: string }).role).toBe("PARENT")
    })

    await withRoles(studentOnlyUserId, ["STUDENT"], async () => {
      const studentRes = await summary("?as=parent")
      expect(studentRes.status).toBe(403)
    })
  })

  it("answers 422 for an unknown as value", async () => {
    await withRoles(parentOnlyUserId, ["PARENT"], async () => {
      const res = await summary("?as=teacher")
      expect(res.status).toBe(422)
    })
  })
})

describe("messages/contacts ?as=", () => {
  it("a teacher-parent gets the parent view contacts (their child's teachers) with ?as=parent", async () => {
    await teacherParent(async () => {
      const res = await contacts("?as=parent")
      expect(res.status).toBe(200)
      const items = (res.data as { items: Array<{ role: string }> }).items
      expect(items.length).toBeGreaterThan(0)
      for (const item of items) expect(item.role).toBe("TEACHER")
    })
  })

  it("without the parameter a teacher-parent still gets the teacher view contacts (unchanged)", async () => {
    await teacherParent(async () => {
      const res = await contacts()
      expect(res.status).toBe(200)
      const items = (res.data as { items: Array<{ role: string }> }).items
      expect(items.some((i) => i.role === "STUDENT")).toBe(true)
    })
  })

  it("refuses ?as=parent without the parent role (403)", async () => {
    await withRoles(teacherOnlyUserId, ["TEACHER"], async () => {
      const res = await contacts("?as=parent")
      expect(res.status).toBe(403)
    })
  })
})
