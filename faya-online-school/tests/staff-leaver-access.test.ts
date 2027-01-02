/**
 * S1 — someone who leaves loses access the same day.
 *
 * Fault on e3f76dc: PUT and DELETE staff/[id] set the employee to TERMINATED
 * but leave the linked user account open, so the person keeps reading students
 * for the rest of the 8-hour session — through pages that trust the signed
 * token, through /api/v1/auth/me, and through the private calendar feed.
 * Everything here runs against the real route files on a real SQLite database.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs, withSession } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { PUT as staffPUT, DELETE as staffDELETE } from "@/app/api/v1/staff/[id]/route"
import { GET as meGET } from "@/app/api/v1/auth/me/route"
import { GET as feedGET } from "@/app/api/v1/calendar/feed.ics/route"
import { db } from "@/lib/prisma"
import { signSession } from "@/lib/auth/session"

jest.setTimeout(120_000)

let s: TestSchool
let adminId: string

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

/** A linked user + employee pair, like the school helper does for teachers. */
async function leaver(roleKeys: string[], opts: { no: string; guardian?: boolean; student?: boolean } = { no: "L1" }) {
  const roleIds: string[] = []
  for (const key of roleKeys) {
    const role = await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
    roleIds.push(role.id)
  }
  const user = await db.user.create({
    data: {
      email: `leaver-${opts.no.toLowerCase()}-${Date.now()}-${Math.round(Math.random() * 1e6)}@test.local`,
      passwordHash: "x",
      fullName: `Leaver ${opts.no}`,
      calendarToken: `leaver-tok-${opts.no}`,
      pushSubscriptions: { create: [{ endpoint: `https://push.example/${opts.no}`, p256dh: "k", auth: "a" }] },
      roles: { create: roleIds.map((roleId) => ({ roleId })) },
    },
    include: { pushSubscriptions: true, roles: { include: { role: true } } },
  })
  const employee = await db.employee.create({
    data: { schoolId: s.schoolId, userId: user.id, employeeNo: `EMP-${opts.no}`, fullName: `Leaver ${opts.no}`, position: "Teacher", hireDate: DAY, isTeacher: true },
  })
  if (opts.guardian) {
    const guardian = await db.guardian.create({ data: { userId: user.id, fullName: `Guardian ${opts.no}`, phone: "+967-leaver" } })
    const student = await db.student.create({
      data: { schoolId: s.schoolId, studentNo: `S-${opts.no}`, fullName: `Child ${opts.no}`, fullNameAr: `Child ${opts.no}`, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId },
    })
    await db.enrollment.create({ data: { studentId: student.id, classRoomId: s.classRoomId, academicYearId: s.yearId } })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })
  }
  if (opts.student) {
    await db.student.create({
      data: { schoolId: s.schoolId, userId: user.id, studentNo: `ST-${opts.no}`, fullName: `Pupil ${opts.no}`, fullNameAr: `Pupil ${opts.no}`, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId },
    })
  }
  return { user, employee }
}

const roleKeysOf = (user: { roles: { role: { key: string } }[] }) => user.roles.map((r) => r.role.key).sort()

describe("S1a — terminating an employee closes the account in the same transaction", () => {
  it("PUT status=TERMINATED closes a pure staff account: isActive false, calendar token cleared, push subscriptions deleted", async () => {
    const { user, employee } = await leaver(["TEACHER"], { no: "L10" })
    expect(user.isActive).toBe(true)
    expect(user.calendarToken).toBe("leaver-tok-L10")
    expect(user.pushSubscriptions).toHaveLength(1)

    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    expect(["PUT staff/[id] status=TERMINATED", res.status]).toEqual(["PUT staff/[id] status=TERMINATED", 200])

    const after = await db.user.findUnique({ where: { id: user.id }, include: { pushSubscriptions: true } })
    expect(["closed account after PUT", after?.isActive]).toEqual(["closed account after PUT", false])
    expect(["calendar token after PUT", after?.calendarToken]).toEqual(["calendar token after PUT", null])
    expect(["push subscriptions after PUT", after?.pushSubscriptions.length]).toEqual(["push subscriptions after PUT", 0])
  })

  it("DELETE (soft delete) closes the account the same way", async () => {
    const { user, employee } = await leaver(["TEACHER"], { no: "L11" })
    const res = await call(staffDELETE, "/x", { params: { id: employee.id } })
    expect(["DELETE staff/[id]", res.status]).toEqual(["DELETE staff/[id]", 200])

    const after = await db.user.findUnique({ where: { id: user.id }, include: { pushSubscriptions: true } })
    expect(["closed account after DELETE", after?.isActive]).toEqual(["closed account after DELETE", false])
    expect(["calendar token after DELETE", after?.calendarToken]).toEqual(["calendar token after DELETE", null])
    expect(["push subscriptions after DELETE", after?.pushSubscriptions.length]).toEqual(["push subscriptions after DELETE", 0])
    const emp = await db.employee.findUnique({ where: { id: employee.id } })
    expect(["employee status after DELETE", emp?.status]).toEqual(["employee status after DELETE", "TERMINATED"])
  })

  it("an employee who is also a parent keeps the account and keeps only PARENT or STUDENT roles", async () => {
    const { user, employee } = await leaver(["TEACHER", "PARENT"], { no: "L12", guardian: true })
    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    expect(["PUT terminate for staff+parent", res.status]).toEqual(["PUT terminate for staff+parent", 200])

    const after = await db.user.findUnique({ where: { id: user.id }, include: { roles: { include: { role: true } } } })
    expect(["account kept for a parent", after?.isActive]).toEqual(["account kept for a parent", true])
    expect(["staff roles removed, family roles kept", roleKeysOf(after!)]).toEqual(["staff roles removed, family roles kept", ["PARENT"]])
  })

  it("an employee who is also a student keeps the account and keeps only STUDENT", async () => {
    const { user, employee } = await leaver(["TEACHER", "STUDENT"], { no: "L13", student: true })
    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    expect(["PUT terminate for staff+student", res.status]).toEqual(["PUT terminate for staff+student", 200])

    const after = await db.user.findUnique({ where: { id: user.id }, include: { roles: { include: { role: true } } } })
    expect(["account kept for a student", after?.isActive]).toEqual(["account kept for a student", true])
    expect(["staff roles removed for a student", roleKeysOf(after!)]).toEqual(["staff roles removed for a student", ["STUDENT"]])
  })

  it("setting the person back to ACTIVE does not open the account again", async () => {
    const { user, employee } = await leaver(["TEACHER"], { no: "L14" })
    await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    const afterTerm = await db.user.findUnique({ where: { id: user.id } })
    expect(["account closed on termination", afterTerm?.isActive]).toEqual(["account closed on termination", false])

    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "ACTIVE" } })
    expect(["PUT status back to ACTIVE", res.status]).toEqual(["PUT status back to ACTIVE", 200])
    const afterActive = await db.user.findUnique({ where: { id: user.id } })
    const emp = await db.employee.findUnique({ where: { id: employee.id } })
    expect(["employee ACTIVE again", emp?.status]).toEqual(["employee ACTIVE again", "ACTIVE"])
    expect(["account still closed after reactivation", afterActive?.isActive]).toEqual(["account still closed after reactivation", false])
  })

  it("a closed account cannot sign in and its still-valid token is refused by auth/me", async () => {
    const { user, employee } = await leaver(["TEACHER"], { no: "L15" })
    await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })

    // Fresh sign-in is refused (this already worked on e3f76dc; kept as a guard).
    const { POST: loginPOST } = await import("@/app/api/v1/auth/login/route")
    const login = await call(loginPOST, "/x", { method: "POST", body: { email: user.email, password: "whatever" } })
    expect([login.status, login.error?.code ?? login.error]).not.toEqual([200, undefined])

    // The 8-hour token, however, kept working on the pages on e3f76dc.
    const token = await signSession({ sub: user.id, email: user.email, name: user.fullName, locale: "en", roles: ["TEACHER"], perms: [] })
    const me = await withSession(token, () => meGET(new Request("http://localhost:3000/api/v1/auth/me")))
    expect(["auth/me for a closed account", me.status]).toEqual(["auth/me for a closed account", 401])
  })
})

describe("S1a — the role rules of src/lib/role-rules.ts hold for terminations", () => {
  it("nobody ends their own employment (PUT and DELETE)", async () => {
    const { employee } = await leaver(["SCHOOL_ADMIN"], { no: "L20" })
    // signInAs("SCHOOL_ADMIN") in beforeAll created the actor; link the actor's
    // user id to this employee so the actor would be ending their own job.
    const actor = await db.user.findUnique({ where: { id: adminId }, include: { roles: { include: { role: true } } } })
    await db.employee.update({ where: { id: employee.id }, data: { userId: adminId } })

    const put = await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    expect(["self-termination via PUT", [put.status, put.data?.id ?? null]]).toEqual(["self-termination via PUT", [403, null]])
    const del = await call(staffDELETE, "/x", { params: { id: employee.id } })
    expect(["self-termination via DELETE", del.status]).toEqual(["self-termination via DELETE", 403])

    const emp = await db.employee.findUnique({ where: { id: employee.id } })
    expect(["own employment unchanged", emp?.status]).toEqual(["own employment unchanged", "ACTIVE"])
    expect(["actor still has roles", roleKeysOf(actor!)]).toEqual(["actor still has roles", ["SCHOOL_ADMIN"]])
  })

  it("only a super administrator ends a super administrator's employment", async () => {
    const superTarget = await leaver(["SUPER_ADMIN"], { no: "L21" })

    const byAdmin = await call(staffPUT, "/x", { method: "PUT", params: { id: superTarget.employee.id }, body: { status: "TERMINATED" } })
    expect(["school admin ends a super admin", byAdmin.status]).toEqual(["school admin ends a super admin", 403])
    const after = await db.employee.findUnique({ where: { id: superTarget.employee.id } })
    expect(["super admin employment unchanged", after?.status]).toEqual(["super admin employment unchanged", "ACTIVE"])

    await signInAs("SUPER_ADMIN")
    const bySuper = await call(staffPUT, "/x", { method: "PUT", params: { id: superTarget.employee.id }, body: { status: "TERMINATED" } })
    expect(["super admin ends a super admin", bySuper.status]).toEqual(["super admin ends a super admin", 200])
    const closed = await db.user.findUnique({ where: { id: superTarget.user.id } })
    expect(["super admin account closed by super admin", closed?.isActive]).toEqual(["super admin account closed by super admin", false])
    await signInAs("SCHOOL_ADMIN", adminId)
  })
})

describe("S1c — the private calendar feed", () => {
  it("answers 404 for a closed account and still 404 for an unknown token", async () => {
    const { employee } = await leaver(["TEACHER"], { no: "L30" })
    expect((await call(feedGET, "/x?token=leaver-tok-L30")).status).toBe(200)

    await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    const closed = await call(feedGET, "/x?token=leaver-tok-L30")
    expect(["calendar feed for a closed account", closed.status]).toEqual(["calendar feed for a closed account", 404])
    expect((await call(feedGET, "/x?token=never-a-token")).status).toBe(404)
    expect((await call(feedGET, "/x")).status).toBe(404)
  })
})

describe("S1e — after closing, the answer shows the classes and timetable lessons that still have this teacher", () => {
  it("PUT and DELETE list the homeroom classes, the taught subjects and their timetable slots", async () => {
    const { employee } = await leaver(["TEACHER"], { no: "L40" })
    const room = await db.classRoom.create({ data: { schoolId: s.schoolId, academicYearId: s.yearId, gradeLevelId: s.gradeLevelId, name: "1C", nameAr: "1C", homeroomTeacherId: employee.id } })
    const subject2 = await db.subject.create({ data: { schoolId: s.schoolId, code: "SCI", name: "Science", nameAr: "Science" } })
    const cs = await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject2.id, teacherId: employee.id } })
    await db.timetableSlot.create({ data: { classRoomId: room.id, classSubjectId: cs.id, dayOfWeek: 0, startTime: "08:00", endTime: "08:45" } })
    await db.timetableSlot.create({ data: { classRoomId: room.id, classSubjectId: cs.id, dayOfWeek: 2, startTime: "09:00", endTime: "09:45" } })

    const res = await call(staffPUT, "/x", { method: "PUT", params: { id: employee.id }, body: { status: "TERMINATED" } })
    const teaching = (res.data as { affectedTeaching?: unknown } | undefined)?.affectedTeaching
    expect(["termination response shows remaining teaching", teaching !== undefined]).toEqual(["termination response shows remaining teaching", true])
    expect((teaching as { homeroomClasses: { id: string }[] }).homeroomClasses.map((c) => c.id)).toContain(room.id)
    const taught = (teaching as { classSubjects: { slots: unknown[] }[] }).classSubjects
    expect(taught).toHaveLength(1)
    expect(taught[0].slots).toHaveLength(2)

    const del = await call(staffDELETE, "/x", { params: { id: employee.id } })
    expect(["delete response shows remaining teaching", (del.data as { affectedTeaching?: unknown }).affectedTeaching !== undefined]).toEqual(
      ["delete response shows remaining teaching", true]
    )
  })
})

describe("S1b — pages must never read the session without the database check", () => {
  it("no file under src/app reads the session in another way (only the sign-out route may)", () => {
    const APP = path.resolve(__dirname, "../src/app")
    const allowed = new Set(["api/v1/auth/logout/route.ts"])
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(e.name) && readFileSync(p, "utf8").includes("getSession")) {
          const rel = path.relative(APP, p).replaceAll("\\", "/")
          if (!allowed.has(rel)) offenders.push(rel)
        }
      }
    }
    walk(APP)
    expect(offenders).toEqual([])
  })
})
