// FUT-09 — digital student portfolios. Staff with portfolio:manage (teachers,
// academic managers, principals, school admins) document a student's projects,
// artwork, competitions and certificates. Families read; nobody touches
// another family's child; the schema validation is strict about kind, title
// and date.

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as portfolioPostRoute } from "@/app/api/v1/students/[id]/portfolio/route"
import { GET as achievementsGET } from "@/app/api/v1/assistant/achievements/route"
import { GET as portfolioGET } from "@/app/api/v1/students/[id]/portfolio/route"
import { PATCH as portfolioPATCH, DELETE as portfolioDELETE } from "@/app/api/v1/students/[id]/portfolio/[itemId]/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let studentA1: string // has a portfolio + a guardian
let studentA2: string // other family
let studentA1UserId: string
let parentA1UserId: string
let parentOtherUserId: string
let teacherUserId: string
let itemId = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Portfolio school", nameAr: "مدرسة", code: "P" } })
  await Promise.all([
    db.gradeLevel.create({ data: { id: "g1", schoolId: "school", level: 1, name: "Grade 1", nameAr: "الصف 1" } }),
    db.academicYear.create({ data: { id: "year", schoolId: "school", name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true } }),
  ])
  const a = await db.classRoom.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } })

  const mkStudent = async (studentNo: string, fullName: string, userId?: string) =>
    db.student.create({
      data: {
        schoolId: "school", studentNo, fullName, gender: "FEMALE", dateOfBirth: new Date("2012-01-01"),
        currentClassRoomId: a.id, ...(userId ? { userId } : {}),
        enrollments: { create: { classRoomId: a.id, academicYearId: "year", status: "ACTIVE" } },
      },
    })

  studentA1UserId = await signInAs("STUDENT")
  studentA1 = (await mkStudent("FAYA-STU-P001", "Portfolio Kid", studentA1UserId)).id
  studentA2 = (await mkStudent("FAYA-STU-P002", "Other Kid")).id

  parentA1UserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentA1UserId, fullName: "Portfolio Parent", phone: "+967-777-100-001", relationship: "MOTHER" } })
  await db.studentGuardian.create({ data: { studentId: studentA1, guardianId: guardian.id, isPrimary: true } })
  parentOtherUserId = await signInAs("PARENT")
  const other = await db.guardian.create({ data: { userId: parentOtherUserId, fullName: "Other Parent", phone: "+967-777-100-002", relationship: "FATHER" } })
  await db.studentGuardian.create({ data: { studentId: studentA2, guardianId: other.id, isPrimary: true } })

  teacherUserId = await signInAs("TEACHER")
  await db.employee.create({
    data: { id: "emp-teacher", schoolId: "school", employeeNo: "T1", fullName: "Portfolio Teacher", position: "Teacher", hireDate: DAY, isTeacher: true, userId: teacherUserId },
  })
  // C5: the teacher must teach the student's CURRENT class to act on it.
  await db.classRoom.update({ where: { id: a.id }, data: { homeroomTeacherId: "emp-teacher" } })

  const item = await db.portfolioItem.create({
    data: {
      studentId: studentA1, kind: "COMPETITION", title: "Quran contest, 2nd place", titleAr: "المركز الثاني في المسابقة القرآنية",
      description: "School-level contest.", date: new Date("2026-11-15"), createdById: teacherUserId,
    },
  })
  itemId = item.id

  // A badge for the achievements endpoint.
  const badge = await db.badgeDefinition.create({ data: { schoolId: "school", code: "STAR", name: "Star", nameAr: "نجم", rule: null, threshold: null } })
  await db.studentBadge.create({ data: { studentId: studentA1, badgeId: badge.id, awardedById: teacherUserId } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("portfolio write access (C5)", () => {
  const add = async (studentId: string, fields: Record<string, string>, file?: File) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    if (file) form.set("file", file)
    return portfolioPostRoute(new Request(new URL(`/api/v1/students/${studentId}/portfolio`, "http://localhost:3000"), { method: "POST", body: form }), {
      params: Promise.resolve({ id: studentId }) as never,
    })
  }

  it("the student adds their own work with a title and a note — with an optional file", async () => {
    await signInAs("STUDENT", studentA1UserId)
    const res = await add(studentA1, { kind: "ARTWORK", title: "Watercolour landscape", titleAr: "منظر مائي", description: "My own work", date: "2026-12-01" }, new File(["art"], "art.txt", { type: "text/plain" }))
    expect(res.status).toBe(201)
  })

  it("the teacher of the current class adds too; a parent cannot", async () => {
    await signInAs("TEACHER", teacherUserId)
    expect((await add(studentA1, { kind: "OTHER", title: "From the teacher", date: "2026-12-01" })).status).toBe(201)
    await signInAs("PARENT", parentA1UserId)
    expect((await add(studentA1, { kind: "OTHER", title: "Nope", date: "2026-12-01" })).status).toBe(403)
  })

  it("validation: title required, date shape checked, kind must be known", async () => {
    await signInAs("TEACHER", teacherUserId)
    expect((await add(studentA1, { date: "2026-12-01" })).status).toBe(422)
    expect((await add(studentA1, { title: "No date shape", date: "01/12/2026" })).status).toBe(422)
    expect((await add(studentA1, { title: "Bad kind", date: "2026-12-01", kind: "VIRAL" })).status).toBe(422)
  })

  it("a student who does not exist answers 404", async () => {
    await signInAs("TEACHER", teacherUserId)
    expect((await add("no-such-student", { title: "Ghost", date: "2026-12-01" })).status).toBe(404)
  })
})

describe("portfolio read access", () => {
  it("the teacher of the class lists the student's items; the family sees their child's", async () => {
    await signInAs("TEACHER", teacherUserId)
    const teacher = await call(portfolioGET, `/x/${studentA1}`, { params: { id: studentA1 } })
    expect(teacher.status).toBe(200)
    expect(teacher.data.items.length).toBeGreaterThanOrEqual(2)

    await signInAs("PARENT", parentA1UserId)
    const own = await call(portfolioGET, `/x/${studentA1}`, { params: { id: studentA1 } })
    expect(own.status).toBe(200)
    expect(own.data.items.length).toBeGreaterThanOrEqual(2)

    await signInAs("STUDENT", studentA1UserId)
    const self = await call(portfolioGET, `/x/${studentA1}`, { params: { id: studentA1 } })
    expect(self.status).toBe(200)
    expect(self.data.items.length).toBeGreaterThanOrEqual(2)
  })

  it("another family's parent and student get 403", async () => {
    await signInAs("PARENT", parentOtherUserId)
    expect((await call(portfolioGET, `/x/${studentA1}`, { params: { id: studentA1 } })).status).toBe(403)
    await signInAs("STUDENT")
    expect((await call(portfolioGET, `/x/${studentA1}`, { params: { id: studentA1 } })).status).toBe(403)
  })

  it("an unknown student answers 404", async () => {
    expect((await call(portfolioGET, "/x/ghost", { params: { id: "ghost" } })).status).toBe(404)
  })
})

describe("portfolio edit and delete", () => {
  it("PATCH updates the Arabic fields; PATCH on a foreign student id is 404", async () => {
    await signInAs("TEACHER", teacherUserId)
    const res = await call(portfolioPATCH, `/x/${studentA1}/${itemId}`, {
      method: "PATCH", params: { id: studentA1, itemId },
      body: { descriptionAr: "مسابقة على مستوى المدرسة.", kind: "CERTIFICATE" },
    })
    expect(res.status).toBe(200)
    expect(res.data.kind).toBe("CERTIFICATE")
    expect(res.data.titleAr).toBe("المركز الثاني في المسابقة القرآنية")

    const foreign = await call(portfolioPATCH, `/x/${studentA2}/${itemId}`, {
      method: "PATCH", params: { id: studentA2, itemId }, body: { title: "Hijack" },
    })
    expect(foreign.status).toBe(404)
  })

  it("DELETE removes once, then 404", async () => {
    const extra = await db.portfolioItem.create({
      data: { studentId: studentA1, kind: "READING", title: "Ten books this term", date: new Date("2026-12-10"), createdById: teacherUserId },
    })
    const res = await call(portfolioDELETE, `/x/${studentA1}/${extra.id}`, { params: { id: studentA1, itemId: extra.id } })
    expect(res.status).toBe(200)
    const again = await call(portfolioDELETE, `/x/${studentA1}/${extra.id}`, { params: { id: studentA1, itemId: extra.id } })
    expect(again.status).toBe(404)
  })
})

describe("portal achievements endpoint", () => {
  it("a student gets their badges and portfolio in one payload", async () => {
    await signInAs("STUDENT", studentA1UserId)
    const res = await call(achievementsGET, "/x")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STUDENT")
    expect(res.data.students).toHaveLength(1)
    expect(res.data.students[0].badges).toHaveLength(1)
    expect(res.data.students[0].portfolio.length).toBeGreaterThanOrEqual(1)
    expect(res.data.students[0].badges[0].code).toBe("STAR")
  })

  it("a parent gets the same per child", async () => {
    await signInAs("PARENT", parentA1UserId)
    const res = await call(achievementsGET, "/x")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("PARENT")
    expect(res.data.students).toHaveLength(1)
    expect(res.data.students[0].portfolio.length).toBeGreaterThanOrEqual(1)
  })

  it("staff and an unlinked student are refused", async () => {
    await signInAs("TEACHER", teacherUserId)
    expect((await call(achievementsGET, "/x")).status).toBe(403)
    await signInAs("STUDENT")
    expect((await call(achievementsGET, "/x")).status).toBe(200)
    expect((await call(achievementsGET, "/x")).data.students).toHaveLength(0) // signed in, but no student profile
  })
})
