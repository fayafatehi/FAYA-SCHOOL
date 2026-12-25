// D4 — the small lesson-plan corrections:
//  1. The day belongs to the class-subject-TEACHER pair: a NEW teacher of the
//     class plans a day the OLD teacher planned (old code: 409 duplicate).
//  2. The SAME teacher still cannot plan the same class-subject-day twice —
//     and the answer says so in plain words (PLAN_EXISTS, old code: generic).
//  3. Dates must EXIST: 2026-13-45 and 31 February answer 422 everywhere —
//     lesson plans (create + draft) and the portfolio (add + change) — old
//     code answered 500 or silently saved 31 February as 3 March.
//  4. The admin read list filters by class and date.
//  5. Attendance analytics lists the ACTIVE year's classes; an older class
//     appears only when it held a SUBMITTED session inside the chosen days.

import { createTestDatabase, headersMock, removeTestDatabase, withSession } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { signSession } from "@/lib/auth/session"
import { attendanceAnalytics } from "@/lib/attendance-analytics"
import { GET as adminPlans, POST as createPlan } from "@/app/api/v1/lesson-plans/route"
import { GET as draftPlan } from "@/app/api/v1/lesson-plans/draft/route"
import { POST as addPortfolio } from "@/app/api/v1/students/[id]/portfolio/route"
import { PATCH as editPortfolio } from "@/app/api/v1/students/[id]/portfolio/[itemId]/route"

jest.setTimeout(180_000)

const DAY = new Date("2026-12-01T00:00:00")

let schoolId: string
let teacher1UserId = ""
let teacher2UserId = ""
let adminUserId = ""
let studentUserId = ""
let classAId = ""
let subjectId = ""
let studentId = ""
let newTeacherEmployeeId = ""

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
const params = (p: Record<string, string>) => ({ params: Promise.resolve(p) }) as never

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "D4 school", nameAr: "مدرسة D4", code: "D4" } })
  schoolId = school.id
  await db.gradeLevel.create({ data: { id: "g1", schoolId, level: 1, name: "Grade 1", nameAr: "الصف 1" } })
  await db.academicYear.create({
    data: { id: "yearActive", schoolId, name: "2026-2027", nameAr: "2026-2027", startDate: DAY, endDate: new Date("2027-05-30"), isActive: true },
  })
  await db.academicYear.create({
    data: { id: "yearOld", schoolId, name: "2025-2026", nameAr: "2025-2026", startDate: new Date("2025-08-30"), endDate: new Date("2026-05-30"), isActive: false },
  })
  const [classA, classOldIn, classOldOut] = await Promise.all([
    db.classRoom.create({ data: { schoolId, academicYearId: "yearActive", gradeLevelId: "g1", name: "Grade 1 - A", nameAr: "الصف 1 - أ", section: "A" } }),
    db.classRoom.create({ data: { schoolId, academicYearId: "yearOld", gradeLevelId: "g1", name: "Old - in period", nameAr: "قديم - داخل الفترة", section: "A" } }),
    db.classRoom.create({ data: { schoolId, academicYearId: "yearOld", gradeLevelId: "g1", name: "Old - outside", nameAr: "قديم - خارج الفترة", section: "B" } }),
  ])
  classAId = classA.id
  const subject = await db.subject.create({ data: { schoolId, code: "MA", name: "Mathematics", nameAr: "الرياضيات" } })
  subjectId = subject.id

  const [t1, t2] = await Promise.all([
    db.employee.create({ data: { schoolId, employeeNo: "D4T1", fullName: "Old Teacher", position: "Teacher", hireDate: DAY, isTeacher: true } }),
    db.employee.create({ data: { schoolId, employeeNo: "D4T2", fullName: "New Teacher", position: "Teacher", hireDate: DAY, isTeacher: true } }),
  ])
  // The guard resolves roles from the database — real role keys.
  const roleOf = async (key: string) => db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
  const mkUser = async (email: string, roleKey: string, fullName: string) => {
    const role = await roleOf(roleKey)
    return db.user.create({ data: { email, passwordHash: "x", fullName, roles: { create: { roleId: role.id } } } })
  }
  const u1 = await mkUser("old-teacher@d4.test", "TEACHER", "Old Teacher")
  const u2 = await mkUser("new-teacher@d4.test", "TEACHER", "New Teacher")
  await db.employee.update({ where: { id: t1.id }, data: { userId: u1.id } })
  await db.employee.update({ where: { id: t2.id }, data: { userId: u2.id } })
  teacher1UserId = u1.id
  teacher2UserId = u2.id
  adminUserId = (await mkUser("admin@d4.test", "SCHOOL_ADMIN", "Admin")).id

  // The subject row starts with the OLD teacher — it later changes hands to
  // the new teacher (ClassSubject is unique per class+subject).
  await db.classSubject.create({ data: { classRoomId: classA.id, subjectId: subject.id, teacherId: t1.id } })
  newTeacherEmployeeId = t2.id

  studentUserId = (await mkUser("student@d4.test", "STUDENT", "Student")).id
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "D4-S1", fullName: "Student", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: classA.id },
  })
  studentId = student.id

  // Attendance: the old-year class WITH a session inside the chosen days, the
  // old-year class WITHOUT one, and the active class with one.
  const mkSession = (classRoomId: string, y: number, m: number, d: number) =>
    db.attendanceSession.create({ data: { schoolId, classRoomId, date: new Date(y, m - 1, d), status: "SUBMITTED" } })
  const [sInOld, sActive] = await Promise.all([mkSession(classOldIn.id, 2026, 12, 2), mkSession(classA.id, 2026, 12, 3)])
  await mkSession(classOldOut.id, 2026, 11, 20) // outside the chosen days
  await db.attendanceRecord.createMany({
    data: [
      { sessionId: sInOld.id, studentId: student.id, status: "PRESENT" },
      { sessionId: sActive.id, studentId: student.id, status: "PRESENT" },
    ],
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("D4 — the day belongs to class, subject AND teacher", () => {
  it("a NEW teacher of the class plans a day the OLD teacher planned", async () => {
    // The old teacher plans Monday 2026-12-07 first.
    const t1 = await signSession({ sub: teacher1UserId, email: "", name: "old teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const first = await withSession(t1, () =>
      createPlan(req("POST", { classRoomId: classAId, subjectId, date: "2026-12-07", goals: "Old teacher's goals", steps: "Step 1" }))
    )
    expect(first.status).toBe(200)

    // The subject changes hands: the NEW teacher now teaches it in the class.
    await db.classSubject.updateMany({ where: { classRoomId: classAId, subjectId }, data: { teacherId: newTeacherEmployeeId } })

    // The NEW teacher plans the SAME day — allowed with the new rule (the
    // old (class, subject, date) unique refused with 409).
    const t2 = await signSession({ sub: teacher2UserId, email: "", name: "new teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const second = await withSession(t2, () =>
      createPlan(req("POST", { classRoomId: classAId, subjectId, date: "2026-12-07", goals: "New teacher takes over", steps: "Step 1" }))
    )
    expect(second.status).toBe(200)
    expect(await db.lessonPlan.count({ where: { classRoomId: classAId, subjectId, date: new Date("2026-12-07T00:00:00.000Z") } })).toBe(2)
  })

  it("the SAME teacher planning the same class-subject-day again gets the plain PLAN_EXISTS answer", async () => {
    const t2 = await signSession({ sub: teacher2UserId, email: "", name: "new teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const again = await withSession(t2, () =>
      createPlan(req("POST", { classRoomId: classAId, subjectId, date: "2026-12-07", goals: "Duplicate", steps: "Step 1" }))
    )
    expect(again.status).toBe(409)
    const body = (await again.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe("PLAN_EXISTS")
    expect(body.error.message).toMatch(/already exists/i)
  })
})

describe("D4 — only dates that exist", () => {
  it("lesson plan create answers 422 for 2026-13-45 and 2026-02-31", async () => {
    const t1 = await signSession({ sub: teacher1UserId, email: "", name: "old teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const bad1 = await withSession(t1, () =>
      createPlan(req("POST", { classRoomId: classAId, subjectId, date: "2026-13-45", goals: "g", steps: "s" }))
    )
    expect(bad1.status).toBe(422)
    const bad2 = await withSession(t1, () =>
      createPlan(req("POST", { classRoomId: classAId, subjectId, date: "2026-02-31", goals: "g", steps: "s" }))
    )
    expect(bad2.status).toBe(422)
  })

  it("the draft answers 422 for a date that does not exist", async () => {
    const t1 = await signSession({ sub: teacher1UserId, email: "", name: "old teacher", locale: "en", roles: ["TEACHER"], perms: [] })
    const urlReq = new Request("http://localhost/x?classRoomId=" + classAId + "&subjectId=" + subjectId + "&date=2026-13-45")
    const res = await withSession(t1, () => draftPlan(urlReq))
    expect(res.status).toBe(422)
  })

  it("the portfolio add and change answer 422 for dates that do not exist", async () => {
    const studentToken = await signSession({ sub: studentUserId, email: "", name: "student", locale: "en", roles: ["STUDENT"], perms: [] })
    const form = new FormData()
    form.set("kind", "OTHER")
    form.set("title", "D4 date checks")
    form.set("date", "2026-13-45")
    const badAdd = await withSession(studentToken, () =>
      addPortfolio(new Request("http://localhost/x", { method: "POST", body: form }), params({ id: studentId }))
    )
    expect(badAdd.status).toBe(422)

    // 31 February used to be SAVED as 3 March — now it is refused.
    const febForm = new FormData()
    febForm.set("kind", "OTHER")
    febForm.set("title", "D4 February")
    febForm.set("date", "2026-02-31")
    const febAdd = await withSession(studentToken, () =>
      addPortfolio(new Request("http://localhost/x", { method: "POST", body: febForm }), params({ id: studentId }))
    )
    expect(febAdd.status).toBe(422)
    expect(await db.portfolioItem.count({ where: { studentId, title: "D4 February" } })).toBe(0)

    // A real item, then a change to a broken date must answer 422.
    const okForm = new FormData()
    okForm.set("kind", "OTHER")
    okForm.set("title", "D4 real item")
    okForm.set("date", "2026-12-01")
    const ok = await withSession(studentToken, () =>
      addPortfolio(new Request("http://localhost/x", { method: "POST", body: okForm }), params({ id: studentId }))
    )
    expect(ok.status).toBe(201)
    const itemId = ((await ok.json()) as { data: { id: string } }).data.id
    const badChange = await withSession(studentToken, () =>
      editPortfolio(req("PATCH", { date: "2026-13-45" }), params({ id: studentId, itemId }))
    )
    expect(badChange.status).toBe(422)
    const saved = await db.portfolioItem.findUnique({ where: { id: itemId } })
    expect(saved!.date.toISOString().slice(0, 10)).toBe("2026-12-01")
  })
})

describe("D4 — the admin read list filters by class and date", () => {
  it("filters by classRoomId and date", async () => {
    const adminToken = await signSession({ sub: adminUserId, email: "", name: "admin", locale: "en", roles: ["SCHOOL_ADMIN"], perms: [] })
    const all = await withSession(adminToken, () => adminPlans(req("GET")))
    expect(all.status).toBe(200)
    const allPlans = ((await all.json()) as { data: { plans: { id: string }[] } }).data.plans
    expect(allPlans.length).toBeGreaterThanOrEqual(2)

    const filtered = await withSession(adminToken, () =>
      adminPlans(new Request(`http://localhost/x?classRoomId=${classAId}&date=2026-12-07`))
    )
    expect(filtered.status).toBe(200)
    const planRows = ((await filtered.json()) as { data: { plans: { classRoom: { id: string }; date: string }[] } }).data.plans
    expect(planRows.length).toBeGreaterThanOrEqual(1)
    expect(planRows.every((p) => p.classRoom.id === classAId && p.date.startsWith("2026-12-07"))).toBe(true)

    // A date that does not exist is refused, not a server error.
    for (const date of ["2026-13-45", "2026-02-31"]) {
      const res = await withSession(adminToken, () => adminPlans(new Request(`http://localhost/x?date=${date}`)))
      expect(res.status).toBe(422)
    }
  })
})

describe("D4 — attendance analytics class scope", () => {
  it("lists the active year's classes; an older class only when it held a session in the chosen days", async () => {
    const result = await attendanceAnalytics({ from: "2026-12-01", to: "2026-12-05" }, null)
    const names = result.classes.map((c) => c.className)
    // The active year's class is always listed (even without data).
    expect(names).toContain("Grade 1 - A")
    // The old-year class WITH a session inside the chosen days is listed.
    expect(names).toContain("Old - in period")
    // The old-year class WITHOUT a session in the chosen days is NOT listed.
    expect(names).not.toContain("Old - outside")
  })
})
