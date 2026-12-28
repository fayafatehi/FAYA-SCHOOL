/**
 * S3 — the health card route (students/[id]/health).
 * (This file exists only with the S3 branch: on e3f76dc the route does not
 * exist yet — which is the fault itself. The behavior-level evidence for the
 * old code lives in tests/health-access.test.ts, where the blood type leaks
 * to every staff role through GET students/[id].)
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, type TestSchool } from "./helpers/school"
import { PUT as studentPUT } from "@/app/api/v1/students/[id]/route"
import { GET as healthGET, PUT as healthPUT } from "@/app/api/v1/students/[id]/health/route"
import { db } from "@/lib/prisma"

jest.setTimeout(120_000)

let s: TestSchool

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  await db.student.update({ where: { id: s.own.studentId }, data: { bloodType: "O-", medicalNotes: "Mild asthma — inhaler as needed." } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const plantOfficerRole = async () =>
  db.role.upsert({ where: { key: "HEALTH_OFFICER" }, update: {}, create: { key: "HEALTH_OFFICER", name: "Health Officer / School Nurse", nameAr: "مسؤول الصحة / الممرض المدرسي", isSystem: true } })

const makeNurse = async (tag: string) => {
  await plantOfficerRole()
  const email = `nurse-${tag}-${Date.now()}@test.local`
  await signInAs("SCHOOL_ADMIN")
  const { POST: usersPOST } = await import("@/app/api/v1/users/route")
  await call(usersPOST, "/x", { method: "POST", body: { email, password: "Faya@2026x", fullName: "School Nurse", roleKeys: ["HEALTH_OFFICER"] } })
  return db.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
}

  it("the health card answers for the health officer and the super administrator only", async () => {
    // Make the officer: an admin grants the role to a new user (S3b in
    // action). The Role row exists through the prisma/changes script on a
    // real database; here the test plants it like that script would.
    await db.role.upsert({ where: { key: "HEALTH_OFFICER" }, update: {}, create: { key: "HEALTH_OFFICER", name: "Health Officer / School Nurse", nameAr: "مسؤول الصحة / الممرض المدرسي", isSystem: true } })
    await signInAs("SCHOOL_ADMIN")
    const { POST: usersPOST } = await import("@/app/api/v1/users/route")
    const email = `nurse-${Date.now()}@test.local`
    const created = await call(usersPOST, "/x", { method: "POST", body: { email, password: "Faya@2026x", fullName: "School Nurse", roleKeys: ["HEALTH_OFFICER"] } })
    expect(["admin grants HEALTH_OFFICER", created.status]).toEqual(["admin grants HEALTH_OFFICER", 201])

    await signInAs("TEACHER")
    expect(["teacher opens the health card", (await call(healthGET, "/x", { params: { id: s.own.studentId } })).status]).toEqual(["teacher opens the health card", 403])

    await signInAs("LIBRARIAN")
    expect(["librarian opens the health card", (await call(healthGET, "/x", { params: { id: s.own.studentId } })).status]).toEqual(["librarian opens the health card", 403])

    await signInAs("PARENT", s.own.parentUserId)
    expect(["parent opens the health card", (await call(healthGET, "/x", { params: { id: s.own.studentId } })).status]).toEqual(["parent opens the health card", 403])

    await signInAs("SUPER_ADMIN")
    expect(["super administrator opens the health card", (await call(healthGET, "/x", { params: { id: s.own.studentId } })).status]).toEqual(["super administrator opens the health card", 200])

    // The granted nurse reads the card through the role (fresh from the DB).
    const nurse = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
    await signInAs("HEALTH_OFFICER", nurse.id)
    const card = await call(healthGET, "/x", { params: { id: s.own.studentId } })
    expect(["nurse opens the health card", card.status]).toEqual(["nurse opens the health card", 200])
    expect(["nurse sees the blood type", card.data.bloodType]).toEqual(["nurse sees the blood type", "O-"])
  })

  it("saving the student's other data never empties the health card", async () => {
    await signInAs("SUPER_ADMIN")
    await call(healthPUT, "/x", { method: "PUT", params: { id: s.own.studentId }, body: { bloodType: "O-", medicalNotes: "Mild asthma — inhaler as needed." } })
    // An ordinary edit of the student (the old edit form used to send empty
    // health fields with every save).
    await call(studentPUT, "/x", { method: "PUT", params: { id: s.own.studentId }, body: { fullName: "Child OWN Renamed" } })
    const card = await call(healthGET, "/x", { params: { id: s.own.studentId } })
    expect(["blood type survives the edit", card.data.bloodType]).toEqual(["blood type survives the edit", "O-"])
    expect(["medical note survives the edit", card.data.medicalNotes]).toEqual(["medical note survives the edit", "Mild asthma — inhaler as needed."])
  })

  it("a teacher cannot write the health card; the health officer can", async () => {
    await signInAs("TEACHER")
    expect(["teacher writes the health card", (await call(healthPUT, "/x", { method: "PUT", params: { id: s.own.studentId }, body: { bloodType: "X" } })).status]).toEqual([
      "teacher writes the health card",
      403,
    ])

    const email = `nurse2-${Date.now()}@test.local`
    await db.role.upsert({ where: { key: "HEALTH_OFFICER" }, update: {}, create: { key: "HEALTH_OFFICER", name: "Health Officer / School Nurse", nameAr: "مسؤول الصحة / الممرض المدرسي", isSystem: true } })
    await signInAs("SCHOOL_ADMIN")
    const { POST: usersPOST } = await import("@/app/api/v1/users/route")
    await call(usersPOST, "/x", { method: "POST", body: { email, password: "Faya@2026x", fullName: "Second Nurse", roleKeys: ["HEALTH_OFFICER"] } })
    const nurse = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
    await signInAs("HEALTH_OFFICER", nurse.id)
    const res = await call(healthPUT, "/x", { method: "PUT", params: { id: s.own.studentId }, body: { bloodType: "B+", medicalNotes: "Updated by the nurse." } })
    expect(["nurse writes the health card", res.status]).toEqual(["nurse writes the health card", 200])
    const card = await call(healthGET, "/x", { params: { id: s.own.studentId } })
    expect(["the write landed", card.data.bloodType]).toEqual(["the write landed", "B+"])
  })

  it("opening the health card writes an audit line with who, when and which student — never the content", async () => {
    const viewerId = await signInAs("HEALTH_OFFICER")
    await call(healthGET, "/x", { params: { id: s.own.studentId } })
    const entry = await db.auditLog.findFirst({ where: { entity: "StudentHealth", action: "READ", entityId: s.own.studentId }, orderBy: { createdAt: "desc" } })
    expect(["the audit line exists", entry !== null]).toEqual(["the audit line exists", true])
    expect(["it records who", entry?.userId]).toEqual(["it records who", viewerId])
    expect(["it never stores the content — no notes, no blood type", !entry?.meta || JSON.stringify(entry.meta) === "null" || JSON.stringify(entry.meta) === "{}"]).toEqual([
      "it never stores the content — no notes, no blood type",
      true,
    ])
  })
