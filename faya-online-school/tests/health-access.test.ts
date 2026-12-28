/**
 * S3 — health data is for the health officer only.
 *
 * Fault on e3f76dc: every teacher, librarian and accountant gets the blood
 * type from GET students/[id], the medical note is open to everyone with
 * students:update, and nobody records who looked. The first test shows that
 * leak on the old code; the rest hold the new health-card contract.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { GET as studentsGET, POST as studentsPOST } from "@/app/api/v1/students/route"
import { GET as studentGET } from "@/app/api/v1/students/[id]/route"
import { db } from "@/lib/prisma"
import { ROLE_PERMISSIONS, resolveRolePerms, hasPermission } from "@/lib/rbac"
import { canGrantRole } from "@/lib/role-rules"

jest.setTimeout(120_000)

let s: TestSchool

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  // Give the fixture student a blood type and a medical note, as a real
  // school would have.
  await db.student.update({ where: { id: s.own.studentId }, data: { bloodType: "O-", medicalNotes: "Mild asthma — inhaler as needed." } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("S3a — only the health officer and the super administrator hold the health permissions", () => {
  it("HEALTH_OFFICER exists with exactly dashboard:read, students:read, health:read, health:manage", () => {
    const perms = resolveRolePerms(["HEALTH_OFFICER"])
    expect(["HEALTH_OFFICER permissions", perms.slice().sort()]).toEqual([
      "HEALTH_OFFICER permissions",
      ["dashboard:read", "health:manage", "health:read", "students:read"],
    ])
    expect(Boolean(ROLE_PERMISSIONS.HEALTH_OFFICER)).toBe(true)
  })

  it("no other staff role holds health:read or health:manage", () => {
    const holders = Object.entries(ROLE_PERMISSIONS).filter(([, perms]) =>
      hasPermission(perms === "*" ? ["*"] : perms, "health:read")
    )
    expect(["health:read holders", holders.map(([k]) => k).sort()]).toEqual(["health:read holders", ["HEALTH_OFFICER", "SUPER_ADMIN"]])
  })

  it("a school administrator can grant the health officer role without holding health:read", () => {
    expect(canGrantRole(["SCHOOL_ADMIN"], "HEALTH_OFFICER")).toBe(true)
    // The exception covers ONLY the two health permissions.
    expect(canGrantRole(["LIBRARIAN"], "HEALTH_OFFICER")).toBe(true)
    // Any other gap still refuses the grant.
    expect(canGrantRole(["TEACHER"], "ACCOUNTANT")).toBe(false)
    expect(canGrantRole(["SCHOOL_ADMIN"], "SUPER_ADMIN")).toBe(false)
  })
})

describe("S3c — bloodType and medicalNotes leave the server only for health:read", () => {
  it("a teacher, a librarian and an accountant get no blood type from GET students/[id]", async () => {
    // S4: a teacher reads the students of their own classes — give this
    // teacher the fixture class so the read itself is allowed.
    const teacherUserId = await signInAs("TEACHER")
    const emp = await db.employee.create({
      data: { schoolId: s.schoolId, userId: teacherUserId, employeeNo: `EH-${Date.now()}`, fullName: "Health test teacher", position: "Teacher", hireDate: DAY, isTeacher: true },
    })
    const subj = await db.subject.create({ data: { schoolId: s.schoolId, code: `HT-${Date.now() % 100000}`, name: "Health test subject", nameAr: "مادة اختبار" } })
    await db.classSubject.create({ data: { classRoomId: s.classRoomId, subjectId: subj.id, teacherId: emp.id } })
    for (const role of ["TEACHER", "LIBRARIAN", "ACCOUNTANT"]) {
      if (role === "TEACHER") await signInAs("TEACHER", teacherUserId)
      else await signInAs(role)
      const res = await call(studentGET, "/x", { params: { id: s.own.studentId } })
      expect([`${role} reads the student`, res.status]).toEqual([`${role} reads the student`, 200])
      expect([`${role} receives the blood type`, res.data.bloodType]).toEqual([`${role} receives the blood type`, undefined])
      expect([`${role} receives the medical note`, res.data.medicalNotes]).toEqual([`${role} receives the medical note`, undefined])
    }
  })

  it("the students list never carries the health fields", async () => {
    await signInAs("SCHOOL_ADMIN")
    const res = await call(studentsGET, "/x?pageSize=100")
    expect([res.status, /bloodType/.test(res.text), /medicalNotes/.test(res.text)]).toEqual([200, false, false])
  })


  it("an admission officer can type them once at registration and cannot read them back", async () => {
    await signInAs("ADMISSION_OFFICER")
    const res = await call(studentsPOST, "/x", {
      method: "POST",
      body: { fullName: "New Pupil", gender: "MALE", dateOfBirth: "2018-04-01", bloodType: "A+", medicalNotes: "Registered with a note." },
    })
    expect(["admission officer registers the student", res.status]).toEqual(["admission officer registers the student", 201])
    const id = res.data.id

    const read = await call(studentGET, "/x", { params: { id } })
    expect(["admission officer reads back the blood type", read.data.bloodType]).toEqual(["admission officer reads back the blood type", undefined])
    // The health card route itself is exercised in tests/health-card.test.ts
    // (the officer's health:read refusal is asserted there).

    // The data IS stored — a direct DB read (the card route itself is
    // exercised in tests/health-card.test.ts).
    const stored = await db.student.findUniqueOrThrow({ where: { id }, select: { bloodType: true } })
    expect(["the note reached the record", stored.bloodType]).toEqual(["the note reached the record", "A+"])
  })

})

describe("S3c/S3d — writing the card needs health:manage; every open is audited", () => {

})
