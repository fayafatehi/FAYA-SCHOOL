import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as enrollPOST } from "@/app/api/v1/admissions/[id]/enroll/route"
import { GET as matchesGET } from "@/app/api/v1/admissions/[id]/guardian-matches/route"
import { GET as studentGET } from "@/app/api/v1/students/[id]/route"
import { phonesMatch, normalizePhone } from "@/lib/phone"

// Review finding R1: enrolment must never link an existing guardian by
// itself. Staff choose "same person" (a guardian they name, whose phone
// matches the application) or "new guardian" (the default). Phones compare
// by digits only with a leading 00 equal to +, and a family must never see
// another family's child through a shared phone number.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let schoolId: string
let staffId: string

async function makeApplication(tag: string, phone: string) {
  return db.admissionApplication.create({
    data: {
      schoolId,
      applicationNo: `APP-R1-${tag}`,
      fullName: `Child ${tag}`,
      fullNameAr: `Child ${tag}`,
      gender: "MALE",
      dateOfBirth: DAY,
      parentName: `Parent ${tag}`,
      parentPhone: phone,
      status: "APPROVED",
    },
  })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "R1 school", nameAr: "R1 school", code: "R1" } })
  schoolId = school.id
  const year = await db.academicYear.create({
    data: { schoolId, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true },
  })
  await db.term.create({ data: { academicYearId: year.id, name: "T", nameAr: "T", startDate: DAY, endDate: DAY, isActive: true } })
  staffId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

// Some tests sign in as a parent; every test below starts as staff again.
beforeEach(async () => {
  await signInAs("SCHOOL_ADMIN", staffId)
})

const enroll = (id: string, body: Record<string, unknown>) =>
  call(enrollPOST, "/api/v1/xx", { method: "POST", body, params: { id } })

const matches = (id: string) => call(matchesGET, "/api/v1/xx", { params: { id } })

it("compares phones by digits only, with a leading 00 like +", () => {
  expect(phonesMatch("+967712345678", "00967 712 345 678")).toBe(true)
  expect(phonesMatch("0096712345678", "+967 123 456 78")).toBe(true)
  expect(phonesMatch("+967712345678", "+964712345678")).toBe(false)
  expect(phonesMatch("", "+967712345678")).toBe(false)
  expect(normalizePhone("+967 712 345 678")).toBe("967712345678")
})

it("three requests at once make one student", async () => {
  const app = await makeApplication("RACE", "+967711000111")
  const results = await Promise.all([
    enroll(app.id, { classRoomId: "" }),
    enroll(app.id, { classRoomId: "" }),
    enroll(app.id, { classRoomId: "" }),
  ])
  const created = results.filter((r) => r.status === 201)
  expect(created).toHaveLength(1)
  for (const r of results) {
    if (r.status !== 201) expect(r.error?.code).toBe("ALREADY_ENROLLED")
  }
  expect(await db.student.count({ where: { fullName: "Child RACE" } })).toBe(1)
  expect((await db.admissionApplication.findUnique({ where: { id: app.id } }))?.status).toBe("ENROLLED")
})

it("an unrelated parent with the same phone cannot open the new child", async () => {
  // A guardian that already exists with the same number, with a login.
  const parentUserId = await signInAs("PARENT")
  const stranger = await db.guardian.create({
    data: { userId: parentUserId, fullName: "ZZUNRELATED Parent", phone: "00967 711 222 333", email: "stranger-r1@test.local" },
  })
  const app = await makeApplication("STRANGER", "+967711222333")

  // Staff take the default: a new guardian made from the application.
  await signInAs("SCHOOL_ADMIN", staffId)
  const res = await enroll(app.id, { classRoomId: "", guardianChoice: "new" })
  expect(res.status).toBe(201)
  const studentId = (res.data as { studentId: string }).studentId

  // The stranger's guardian profile has no new link and sees nothing.
  expect(await db.studentGuardian.count({ where: { guardianId: stranger.id } })).toBe(0)
  await signInAs("PARENT", parentUserId)
  expect((await call(studentGET, "/x", { params: { id: studentId } })).status).toBe(403)

  // The child's guardian is a brand-new profile without a login.
  const links = await db.studentGuardian.findMany({ where: { studentId }, include: { guardian: true } })
  expect(links).toHaveLength(1)
  expect(links[0].guardian.userId).toBeNull()
  expect(links[0].guardian.fullName).toBe("Parent STRANGER")
})

it("the same phone with spaces is found, and nobody is enrolled without a choice", async () => {
  const guardian = await db.guardian.create({
    data: { fullName: "Same Phone Parent", phone: "+967 712 345 678" },
  })
  const app = await makeApplication("SPACED", "00967712345678")

  // The dialog's lookup shows the guardian, with the saved number unchanged.
  const lookup = await matches(app.id)
  expect(lookup.status).toBe(200)
  const found = (lookup.data as { matches: { id: string; phone: string; hasLogin: boolean; children: unknown[] }[] }).matches
  expect(found).toHaveLength(1)
  expect(found[0].id).toBe(guardian.id)
  expect(found[0].phone).toBe("+967 712 345 678")
  expect(found[0].hasLogin).toBe(false)
  expect(found[0].children).toEqual([])

  // Enrolling without a choice is refused with the matches; nobody enrols.
  const res = await enroll(app.id, { classRoomId: "" })
  expect(res.status).toBe(409)
  expect(res.error?.code).toBe("GUARDIAN_MATCH_REQUIRED")
  const detail = res.error as unknown as { details?: { matches?: { id: string }[] } }
  expect(detail.details?.matches?.map((m) => m.id)).toContain(guardian.id)
  expect((await db.admissionApplication.findUnique({ where: { id: app.id } }))?.studentId).toBeNull()
  expect(await db.student.count({ where: { fullName: "Child SPACED" } })).toBe(0)
})

it("a chosen guardian gets the child and no copy is made", async () => {
  const parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({
    data: { userId: parentUserId, fullName: "Chosen Parent", phone: "+967700111222", email: "chosen-r1@test.local" },
  })
  const existingChild = await db.student.create({
    data: { schoolId, studentNo: "NO-R1-A", fullName: "Chosen Child A", gender: "FEMALE", dateOfBirth: DAY },
  })
  await db.studentGuardian.create({ data: { studentId: existingChild.id, guardianId: guardian.id, isPrimary: true } })
  const app = await makeApplication("CHOSEN", "+967700111222")

  await signInAs("SCHOOL_ADMIN", staffId)
  const res = await enroll(app.id, { classRoomId: "", guardianId: guardian.id })
  expect(res.status).toBe(201)
  const studentId = (res.data as { studentId: string }).studentId

  // Exactly one guardian keeps this number, linked to both children.
  expect(await db.guardian.count({ where: { fullName: "Chosen Parent" } })).toBe(1)
  const link = await db.studentGuardian.findUnique({
    where: { studentId_guardianId: { studentId, guardianId: guardian.id } },
  })
  expect(link).not.toBeNull()

  const audit = await db.auditLog.findFirst({ where: { action: "ENROLL", entityId: app.id } })
  const meta = JSON.parse(audit?.meta ?? "{}") as { guardianMatched?: boolean; guardianReused?: boolean }
  expect(meta.guardianMatched).toBe(true)
  expect(meta.guardianReused).toBe(true)
})

it("a guardianId whose phone does not match is never linked", async () => {
  const wrong = await db.guardian.create({ data: { fullName: "Wrong Parent", phone: "+967999888777" } })
  const app = await makeApplication("MISMATCH", "+967777666555")
  const res = await enroll(app.id, { classRoomId: "", guardianId: wrong.id })
  expect(res.status).toBe(201)
  const studentId = (res.data as { studentId: string }).studentId
  const links = await db.studentGuardian.findMany({ where: { studentId }, include: { guardian: true } })
  expect(links).toHaveLength(1)
  expect(links[0].guardianId).not.toBe(wrong.id)
  expect(links[0].guardian.fullName).toBe("Parent MISMATCH")
})

it("choosing new guardian while matches exist enrols with a new profile", async () => {
  await db.guardian.create({ data: { fullName: "Existing Same Phone", phone: "+967700444555" } })
  const app = await makeApplication("NEWCHOICE", "+967700444555")
  const res = await enroll(app.id, { classRoomId: "", guardianChoice: "new" })
  expect(res.status).toBe(201)
  const studentId = (res.data as { studentId: string }).studentId
  const links = await db.studentGuardian.findMany({ where: { studentId }, include: { guardian: true } })
  expect(links).toHaveLength(1)
  expect(links[0].guardian.fullName).toBe("Parent NEWCHOICE")

  const audit = await db.auditLog.findFirst({ where: { action: "ENROLL", entityId: app.id } })
  const meta = JSON.parse(audit?.meta ?? "{}") as { guardianMatched?: boolean; guardianReused?: boolean }
  expect(meta.guardianMatched).toBe(true)
  expect(meta.guardianReused).toBe(false)
})
