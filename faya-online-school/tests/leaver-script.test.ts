/**
 * S1d — the leaver-account script for people who left before the repair.
 * (Runs on the branch; on e3f76dc the script does not exist yet — the fault it
 * repairs is shown by tests/staff-leaver-access.test.ts, where a TERMINATED
 * employee's account is still active.)
 */
import { createTestDatabase, headersMock, removeTestDatabase } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, createSchool, type TestSchool } from "./helpers/school"
import { closeLeaverAccounts } from "../prisma/changes/2026-12-28-leaver-accounts"

jest.setTimeout(120_000)

let s: TestSchool
beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
})
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

/** A pre-repair leaver: employment ended, account untouched. */
async function preRepairLeaver(no: string, opts: { guardian?: boolean } = {}) {
  const roleIds: string[] = []
  for (const key of ["TEACHER", ...(opts.guardian ? ["PARENT"] : [])]) {
    const role = await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, nameAr: key } })
    roleIds.push(role.id)
  }
  const user = await db.user.create({
    data: {
      email: `old-leaver-${no.toLowerCase()}-${Date.now()}-${Math.round(Math.random() * 1e6)}@test.local`,
      passwordHash: "x",
      fullName: `Old leaver ${no}`,
      calendarToken: `old-tok-${no}`,
      pushSubscriptions: { create: [{ endpoint: `https://push.example/old/${no}`, p256dh: "k", auth: "a" }] },
      roles: { create: roleIds.map((roleId) => ({ roleId })) },
    },
  })
  const employee = await db.employee.create({
    data: { schoolId: s.schoolId, userId: user.id, employeeNo: `OLD-${no}`, fullName: `Old leaver ${no}`, position: "Teacher", hireDate: DAY, isTeacher: true, status: "TERMINATED" },
  })
  if (opts.guardian) {
    const guardian = await db.guardian.create({ data: { userId: user.id, fullName: `Old guardian ${no}`, phone: "+967-old" } })
    const student = await db.student.create({
      data: { schoolId: employee.schoolId, studentNo: `OLD-S-${no}`, fullName: `Old child ${no}`, fullNameAr: `Old child ${no}`, gender: "MALE", dateOfBirth: DAY },
    })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })
  }
  return { user, employee }
}

describe("S1d — prisma/changes/2026-12-28-leaver-accounts.ts", () => {
  it("lists pre-repair leavers without changing anything until --commit", async () => {
    const pure = await preRepairLeaver("P1")
    const withFamily = await preRepairLeaver("P2", { guardian: true })

    const dry = await closeLeaverAccounts(false)
    expect(["listed", dry.listed]).toEqual(["listed", 2])
    expect(["dry run closes nothing", dry.closed]).toEqual(["dry run closes nothing", 0])
    expect(["dry run strips nothing", dry.rolesStripped]).toEqual(["dry run strips nothing", 0])
    expect(dry.employeeNos).toEqual(expect.arrayContaining(["OLD-P1", "OLD-P2"]))

    const pureStill = await db.user.findUnique({ where: { id: pure.user.id }, include: { pushSubscriptions: true, roles: { include: { role: true } } } })
    expect(["account untouched by dry run", pureStill?.isActive]).toEqual(["account untouched by dry run", true])
    expect(["push untouched by dry run", pureStill?.pushSubscriptions.length]).toEqual(["push untouched by dry run", 1])
    const familyStill = await db.user.findUnique({ where: { id: withFamily.user.id }, include: { roles: { include: { role: true } } } })
    expect(["family account untouched by dry run", familyStill?.roles.map((r) => r.role.key).sort()]).toEqual(["family account untouched by dry run", ["PARENT", "TEACHER"]])

    const run = await closeLeaverAccounts(true)
    expect(["committed", [run.closed, run.rolesStripped]]).toEqual(["committed", [1, 1]])

    const pureAfter = await db.user.findUnique({ where: { id: pure.user.id }, include: { pushSubscriptions: true } })
    expect(["account closed by --commit", pureAfter?.isActive]).toEqual(["account closed by --commit", false])
    expect(["calendar token cleared by --commit", pureAfter?.calendarToken]).toEqual(["calendar token cleared by --commit", null])
    expect(["push deleted by --commit", pureAfter?.pushSubscriptions.length]).toEqual(["push deleted by --commit", 0])

    const familyAfter = await db.user.findUnique({ where: { id: withFamily.user.id }, include: { roles: { include: { role: true } } } })
    expect(["family account kept", familyAfter?.isActive]).toEqual(["family account kept", true])
    expect(["family roles kept", familyAfter?.roles.map((r) => r.role.key).sort()]).toEqual(["family roles kept", ["PARENT"]])

    // Safe to run twice: the second pass lists the family account but changes
    // nothing, and the closed one is no longer listed at all.
    const again = await closeLeaverAccounts(true)
    expect(["second run", [again.listed, again.closed, again.rolesStripped]]).toEqual(["second run", [1, 0, 0]])
  })
})
