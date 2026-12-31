import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as signPOST } from "@/app/api/v1/transport/sign/route"
import { POST as driverKeyPOST } from "@/app/api/v1/transport/vehicles/[id]/driver-key/route"
import { GET as signaturesGET } from "@/app/api/v1/transport/signatures/route"
import { SIG_PNG as FIX_PNG } from "./helpers/signature-fixtures"

// K5 (plan v3 part B) — the handover RECORD rules:
//  - the tablet authenticates with the DRIVER key (hashed, expiring); wrong,
//    unknown, expired and switched-off keys answer the same 401
//  - WHO the child was handed to comes from the child's pickup list (an
//    unblocked guardian or a school-added person); a BLOCKED guardian is
//    refused with the fixed driver text — never the reason; somebody not on
//    the list is only recorded with the school's phone authorization
//  - the record time must be within the last 24 hours; one record per
//    child+trip+direction — a duplicate keeps the FIRST (409)
//  - the phone authorization tells the school at once
//  - reading stays role-scoped: the school's newest for transport:read
//    staff, the children's own for parents, the student's own — the image
//    verbatim, the driver key never appearing anywhere.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

const SIG_PNG = FIX_PNG

let adminId = "", teacherId = "", parentUserId = "", studentUserId = ""
let vehicleId = "", routeId = "", guardianLinkId = ""
let driverKey = ""

let signBody: Record<string, unknown>

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R", timezone: "Asia/Aden" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  teacherId = await signInAs("TEACHER")
  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Bus Kid", fullNameAr: "طفل الباص", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  await db.student.create({ data: { id: "st2", schoolId: "school", studentNo: "S-0002", fullName: "Walk Kid", gender: "FEMALE", dateOfBirth: DAY } })
  parentUserId = await signInAs("PARENT")
  await db.guardian.create({ data: { userId: parentUserId, fullName: "Guardian", phone: "+967700000001" } })
  guardianLinkId = (await db.studentGuardian.create({ data: { studentId: "st1", guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, isPrimary: true } })).id

  const vehicle = await db.vehicle.create({
    data: { schoolId: "school", plateNo: "SA-24-SIGN", isActive: true },
  })
  vehicleId = vehicle.id
  await db.vehicle.create({ data: { schoolId: "school", plateNo: "SA-24-DEAD", isActive: false } })
  const route = await db.transportRoute.create({
    data: { schoolId: "school", vehicleId: vehicle.id, name: "Route S", tripStartMorning: "00:00", tripEndMorning: "23:59" },
  })
  routeId = route.id
  await db.studentTransport.create({ data: { studentId: "st1", routeId: route.id, stopName: "Gate" } })

  await signInAs("SCHOOL_ADMIN", adminId)
  const keyRes = await call(driverKeyPOST, "/api/v1/transport/vehicles/x/driver-key", { method: "POST", params: { id: vehicleId } })
  expect(keyRes.status).toBe(201)
  driverKey = keyRes.data.driverKey

  signBody = { driverKey, studentId: "st1", direction: "PICKUP", signedByName: "Guardian Name", signatureData: SIG_PNG, pickupPersonId: guardianLinkId }
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("POST /api/v1/transport/sign — keys and pickup list", () => {
  test("the driver key posts a record without any session; the key is hashed on the vehicle", async () => {
    signOut()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody })
    expect(res.status).toBe(201)
    expect(res.data.handedToName).toBe("Guardian")
    const row = await db.transportHandoverSignature.findUniqueOrThrow({ where: { id: res.data.handoverId }, include: { vehicle: true } })
    expect(row.routeId).toBe(routeId)
    expect(row.vehicle.driverKeyHash).not.toBe(driverKey)
    expect(JSON.stringify(res.data)).not.toContain(driverKey)
  })

  test("a wrong key and an unknown key answer the same 401", async () => {
    signOut()
    const wrong = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody, driverKey: "0".repeat(64) } })
    const unknown = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody, driverKey: "f".repeat(64) } })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.error?.message).toBe(unknown.error?.message)
  })

  test("an expired driver key is refused like an unknown one", async () => {
    await db.vehicle.update({ where: { id: vehicleId }, data: { driverKeyExpiresAt: new Date(Date.now() - 60_000) } })
    signOut()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody })
    expect(res.status).toBe(401)
    await db.vehicle.update({ where: { id: vehicleId }, data: { driverKeyExpiresAt: null } })
  })

  test("a BLOCKED guardian is refused with the fixed text, never the reason", async () => {
    await db.studentGuardian.update({ where: { id: guardianLinkId }, data: { accessBlocked: true } })
    signOut()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody })
    expect(res.status).toBe(403)
    expect(res.error?.message).toBe("Do not hand over. Call the school.")
    await db.studentGuardian.update({ where: { id: guardianLinkId }, data: { accessBlocked: false } })
  })

  test("a school-added pickup person works; an unknown person is refused like a blocked one", async () => {
    signOut()
    const added = await db.transportPickupPerson.create({
      data: { schoolId: "school", studentId: "st1", name: "Aunt Mary", phone: "+967700000009", relation: "Aunt" },
    })
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody, direction: "DROPOFF", signedByName: "Aunt Mary", pickupPersonId: added.id } })
    expect(res.status).toBe(201)
    expect(res.data.handedToName).toBe("Aunt Mary")

    const stranger = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody, pickupPersonId: "no-such-person" } })
    expect(stranger.status).toBe(403)
    expect(stranger.error?.message).toBe("Do not hand over. Call the school.")
  })

  test("somebody not on the list is only recorded with the school's phone authorization, and the school is told", async () => {
    signOut()
    const withoutStaff = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: { ...signBody, pickupPersonId: undefined, allowedByPhone: true },
    })
    expect(withoutStaff.status).toBe(422)
    // L4.4: the staff member is chosen from the SERVER's list (an id of an
    // open account holding the authorizing roles) and is re-checked here —
    // a bare typed name is no longer trusted.
    const allowed = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: { ...signBody, pickupPersonId: undefined, allowedByPhone: true, allowedByStaffId: adminId },
    })
    expect(allowed.status).toBe(409) // the PICKUP record for today already exists
    // Use DROPOFF to see the mark land (the added-person test's DROPOFF is
    // removed first — one record per child+trip+direction keeps the first).
    await db.transportHandoverSignature.deleteMany({ where: { studentId: "st1", direction: "DROPOFF" } })
    const dropoff = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: { ...signBody, direction: "DROPOFF", pickupPersonId: undefined, allowedByPhone: true, allowedByStaffId: adminId },
    })
    expect(dropoff.status).toBe(201)
    const row = await db.transportHandoverSignature.findUniqueOrThrow({ where: { id: dropoff.data.handoverId } })
    expect(row.allowedByPhone).toBe(true)
    expect(row.allowedByStaffId).toBe(adminId)
    expect(row.allowedByStaff).not.toBe("Guardian Name") // the ACCOUNT's name
    expect(row.allowedByStaff).toBeTruthy()
    expect(row.handedToName).toBe("Guardian Name")
    // The school is told at once — generic words, no names.
    const notifications = await db.notification.findMany({ where: { title: "Handover allowed by phone" } })
    expect(notifications.length).toBeGreaterThan(0)
    for (const n of notifications) {
      expect(`${n.title} ${n.body} ${n.titleAr ?? ""} ${n.bodyAr ?? ""}`).not.toContain("Guardian")
    }
  })
})

describe("POST /api/v1/transport/sign — time and uniqueness", () => {
  test("a record dated last week is refused", async () => {
    signOut()
    const old = new Date(Date.now() - 6 * 24 * 60 * 60_000).toISOString()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody, direction: "DROPOFF", capturedAt: old } })
    expect(res.status).toBe(422)
  })

  test("one record per child, trip and direction — a duplicate keeps the FIRST", async () => {
    signOut()
    // The PICKUP record from the first test already exists; a second one is
    // refused with 409 and the first row is unchanged.
    const countBefore = await db.transportHandoverSignature.count({ where: { studentId: "st1", direction: "PICKUP" } })
    const dup = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody })
    expect(dup.status).toBe(409)
    expect(await db.transportHandoverSignature.count({ where: { studentId: "st1", direction: "PICKUP" } })).toBe(countBefore)
  })

  test("outside the route's trip windows the record is refused", async () => {
    signOut()
    await db.transportRoute.update({ where: { id: routeId }, data: { tripStartMorning: "00:00", tripEndMorning: "00:01" } })
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody, direction: "DROPOFF", allowedByPhone: true, allowedByStaff: "Nadia Principal" } })
    expect(res.status).toBe(422)
    await db.transportRoute.update({ where: { id: routeId }, data: { tripStartMorning: "00:00", tripEndMorning: "23:59" } })
  })
})

describe("GET /api/v1/transport/signatures — role scoping", () => {
  test("transport:read staff see the school's newest handovers, images included", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STAFF")
    expect(res.data.handovers.length).toBeGreaterThanOrEqual(2)
    expect(res.data.handovers[0].capturedAt >= res.data.handovers[1].capturedAt).toBe(true)
    expect(res.data.handovers[0].signatureData).toBe(SIG_PNG)
    expect(JSON.stringify(res.data)).not.toContain(driverKey)
  })

  test("a teacher without transport:read sees no records (the family branch, like GET /live)", async () => {
    // L4.7: the route now scopes exactly like GET /live — the staff side is
    // decided by the STAFF ROLES; a teacher's role carries no
    // transport:read, so they fall to their own children (none) instead of
    // an error.
    await signInAs("TEACHER", teacherId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("PARENT")
    expect(res.data.handovers).toEqual([])
  })

  test("a parent sees only their child's handovers", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("PARENT")
    expect(res.data.handovers.every((h: { studentName: string }) => h.studentName === "Bus Kid")).toBe(true)
  })

  test("a student sees their own handovers", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STUDENT")
    expect(res.data.handovers.length).toBeGreaterThanOrEqual(2)
  })

  test("an unauthenticated caller is refused", async () => {
    signOut()
    expect((await call(signaturesGET, "/api/v1/transport/signatures")).status).toBe(401)
  })
})
