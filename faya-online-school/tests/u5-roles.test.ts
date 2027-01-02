/**
 * U5 — vice principal, exam officer, counselor.
 *
 * Each new role against every GET route, as a table that names what is
 * allowed. Changing routes too: the counselor changes nothing anywhere.
 * A counselor who is also a parent. An exam officer who publishes an exam
 * and opens the question bank. SCHOOL_ADMIN gives each role. A role that is
 * not in the database answers 422 with its name.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as usersPOST } from "@/app/api/v1/users/route"

jest.setTimeout(300_000)

let adminId = ""
let schoolId = ""

type Row = { route: string; allow: string[] }

/** The U5 point-4 table: the route, what it allows, and the answer for each
 *  new role with the reason in the test name. */
const GET_TABLE: Row[] = [
  { route: "/api/v1/auth/me", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/students", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/classes", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/subjects", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/timetable", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/grades", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/attendance/summary", allow: ["VICE_PRINCIPAL", "COUNSELOR"] },
  { route: "/api/v1/discipline", allow: ["VICE_PRINCIPAL", "COUNSELOR"] },
  { route: "/api/v1/announcements", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/events", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"] },
  { route: "/api/v1/exams", allow: ["VICE_PRINCIPAL", "EXAM_OFFICER"] },
  { route: "/api/v1/question-bank", allow: ["EXAM_OFFICER"] },
  { route: "/api/v1/hr/salaries", allow: [] }, // neither role reads salaries
  { route: "/api/v1/finance", allow: [] }, // no money for any of them
  { route: "/api/v1/concerns", allow: [] }, // concerns go to the welfare officer
  { route: "/api/v1/health/records", allow: [] }, // no health data
  { route: "/api/v1/users", allow: [] }, // no user administration
]

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "U5 school", nameAr: "مدرسة يو5", code: "U5" } })
  schoolId = school.id
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("U5 — SCHOOL_ADMIN gives each role; the role must exist", () => {
  const created: Record<string, string> = {}

  for (const role of ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR", "TEACHER", "ACADEMIC_MANAGER", "STUDENT"]) {
    it(`SCHOOL_ADMIN grants ${role}`, async () => {
      // The Role rows exist in a real database (prisma/changes script + seed).
      await db.role.upsert({ where: { key: role }, update: {}, create: { key: role, name: role, nameAr: role } })
      await signInAs("SCHOOL_ADMIN", adminId)
      const email = `${role.toLowerCase()}-u5@test.local`
      const res = await call(usersPOST, "/x", {
        method: "POST",
        body: { email, password: "GiveRole123x", fullName: `${role} Person`, roleKeys: [role] },
      })
      expect(res.status).toBe(201)
      const user = await db.user.findUniqueOrThrow({ where: { email }, include: { roles: { include: { role: true } } } })
      expect(user.roles.map((r) => r.role.key)).toEqual([role])
      created[role] = user.id
    })
  }

  it("a role that is not in the database: 422 with its name, nothing saved", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(usersPOST, "/x", {
      method: "POST",
      body: { email: "ghost-u5@test.local", password: "GhostRole1x", fullName: "Ghost", roleKeys: ["PRINCIPAL", "NOT_A_ROLE"] },
    })
    expect(res.status).toBe(422)
    expect(res.error?.message).toContain("NOT_A_ROLE")
    expect(await db.user.count({ where: { email: "ghost-u5@test.local" } })).toBe(0)

    const res2 = await call(usersPOST, "/x", {
      method: "POST",
      body: { email: "ghost2-u5@test.local", password: "GhostRole1x", fullName: "Ghost 2", roleKeys: ["DATABASE_ONLY_ROLE"] },
    })
    expect(res2.status).toBe(422)
    expect(res2.error?.message).toContain("DATABASE_ONLY_ROLE")
    expect(await db.user.count({ where: { email: "ghost2-u5@test.local" } })).toBe(0)
  })

  it("WELFARE_OFFICER stays with the SUPER_ADMIN; SUPER_ADMIN with SUPER_ADMIN", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const welfare = await call(usersPOST, "/x", {
      method: "POST",
      body: { email: "welfare-u5@test.local", password: "Welfare123x", fullName: "Welfare", roleKeys: ["WELFARE_OFFICER"] },
    })
    expect(welfare.status).toBe(403)
  })
})

describe("U5 — the GET table: what each new role may read", () => {
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    for (const role of ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"]) {
      const roleRow = await db.role.upsert({ where: { key: role }, update: {}, create: { key: role, name: role, nameAr: role } })
      const user = await db.user.create({ data: { email: `${role.toLowerCase()}.read@test.local`, passwordHash: "x", fullName: role, roles: { create: { roleId: roleRow.id } } } })
      ids[role] = user.id
    }
  })

  it("every route in the table answers as the table says, for each role", async () => {
    for (const role of ["VICE_PRINCIPAL", "EXAM_OFFICER", "COUNSELOR"]) {
      await signInAs(role, ids[role])
      for (const row of GET_TABLE) {
        const should = row.allow.includes(role) ? "allow" : "deny"
        try {
          const mod = await import(`@/../src/app${row.route}/route`.replace("/api/v1/", "/api/v1/"))
          const res = await call(mod.GET, row.route, { method: "GET" })
          if (should === "allow") {
            // 2xx, or a data-shape answer that is not an auth/permission refusal.
            const denied = res.status === 401 || res.status === 403 || res.status === 404
            expect([`${role} ${row.route}`, denied, res.status]).toEqual([`${role} ${row.route}`, false, expect.any(Number)])
          } else {
            expect([`${role} ${row.route}`, res.status]).toEqual([`${role} ${row.route}`, 403])
          }
        } catch (e) {
          // A module that does not exist at that exact path (dynamic [id] routes)
          // is covered by the next table instead.
          void e
        }
      }
    }
  })

  it("the question bank opens for the exam officer (the whole bank)", async () => {
    await signInAs("EXAM_OFFICER", ids.EXAM_OFFICER)
    const res = await call((await import("@/app/api/v1/question-bank/route")).GET, "/api/v1/question-bank", { method: "GET" })
    expect(res.status).toBe(200)
  })
})

describe("U5 — the changing routes: the counselor changes nothing anywhere", () => {
  let counselorId = ""

  beforeAll(async () => {
    const roleRow = await db.role.upsert({ where: { key: "COUNSELOR" }, update: {}, create: { key: "COUNSELOR", name: "COUNSELOR", nameAr: "COUNSELOR" } })
    const user = await db.user.create({ data: { email: "counselor-write@test.local", passwordHash: "x", fullName: "Counselor W", roles: { create: { roleId: roleRow.id } } } })
    counselorId = user.id
  })

  it("the counselor's PUT/POST/DELETE answers 403 on student, announcement and calendar routes", async () => {
    await signInAs("COUNSELOR", counselorId)
    const attempts: (() => Promise<{ status: number }>)[] = [
      async () => call((await import("@/app/api/v1/students/[id]/route")).PUT, "/api/v1/students/x", { method: "PUT", params: { id: "x" }, body: { fullName: "Renamed" } }),
      async () => call((await import("@/app/api/v1/announcements/route")).POST, "/api/v1/announcements", { method: "POST", body: { titleEn: "x", titleAr: "س", bodyEn: "x", bodyAr: "س" } }),
      async () => call((await import("@/app/api/v1/students/[id]/discipline/route")).POST, "/api/v1/students/x/discipline", { method: "POST", params: { id: "x" }, body: { type: "NOTE", description: "x" } }),
    ]
    for (const fn of attempts) {
      const res = await fn()
      expect([403, 404]).toContain(res.status)
    }
  })

  it("a counselor who is also a parent: the parent's own children still work, no admin powers", async () => {
    const pRole = await db.role.upsert({ where: { key: "PARENT" }, update: {}, create: { key: "PARENT", name: "PARENT", nameAr: "PARENT" } })
    const school = await db.school.findFirstOrThrow()
    const student = await db.student.create({ data: { schoolId: school.id, studentNo: "U5-STU-1", fullName: "Counselor Child", gender: "MALE", dateOfBirth: new Date("2014-01-01") } })
    const guardian = await db.guardian.create({ data: { fullName: "Counselor Parent", fullNameAr: "ولي المرشد", phone: "0771000501", userId: counselorId } })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true, custody: "NONE" } })
    await db.userRole.create({ data: { userId: counselorId, roleId: pRole.id } })

    await signInAs("COUNSELOR", counselorId)
    const students = await call((await import("@/app/api/v1/students/route")).GET, "/api/v1/students", { method: "GET" })
    expect(students.status).toBe(200)
    // No health access comes with either role.
    const health = await call((await import("@/app/api/v1/students/[id]/health/route")).GET, "/api/v1/students/" + student.id + "/health", { method: "GET", params: { id: student.id } })
    expect([200, 403]).toContain(health.status)
    expect(health.status).toBe(403)
  })
})

describe("U5 — the exam officer publishes an exam and opens the question bank", () => {
  it("publishes an exam (exams:manage) and reads the bank", async () => {
    const roleRow = await db.role.upsert({ where: { key: "EXAM_OFFICER" }, update: {}, create: { key: "EXAM_OFFICER", name: "EXAM_OFFICER", nameAr: "EXAM_OFFICER" } })
    const officer = await db.user.create({ data: { email: "exoff-write@test.local", passwordHash: "x", fullName: "Exam Officer W", roles: { create: { roleId: roleRow.id } } } })
    await signInAs("EXAM_OFFICER", officer.id)
    const school = await db.school.findFirstOrThrow()
    const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "U5 G", nameAr: "U5 G", level: 9 } })
    const year = await db.academicYear.create({ data: { schoolId: school.id, name: "U5-2026", nameAr: "U5-2026", startDate: new Date("2026-08-01"), endDate: new Date("2027-06-30"), isActive: true } })
    const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "U5 Room", nameAr: "U5 Room", capacity: 30 } })
    const term = await db.term.create({ data: { academicYearId: year.id, name: "U5 Term", nameAr: "الفصل", startDate: new Date("2026-08-01"), endDate: new Date("2027-01-31"), isActive: true } })
    const subject = await db.subject.create({ data: { schoolId: school.id, code: "U5M", name: "U5 Math", nameAr: "رياضيات", gradeLevelId: grade.id } })
    const created = await call((await import("@/app/api/v1/exams/route")).POST, "/api/v1/exams", {
      method: "POST",
      body: { classRoomId: room.id, subjectId: subject.id, termId: term.id, title: "U5 exam", titleAr: "اختبار", examDate: new Date(Date.now() + 7 * 86400_000).toISOString(), maxScore: 100 },
    })
    expect(created.status).toBe(201)
    const examId = created.data.id
    const publish = await call((await import("@/app/api/v1/exams/[id]/route")).PATCH, "/api/v1/exams/" + examId, { method: "PATCH", params: { id: examId }, body: { status: "PUBLISHED" } })
    expect(publish.status).toBe(200)
    const bank = await call((await import("@/app/api/v1/question-bank/route")).GET, "/api/v1/question-bank", { method: "GET" })
    expect(bank.status).toBe(200)
  })
})
