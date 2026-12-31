import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { createHash } from "crypto"

import { db } from "@/lib/prisma"
import { POST as manifestPOST } from "@/app/api/v1/transport/device/manifest/route"
import { POST as signPOST } from "@/app/api/v1/transport/sign/route"
import { SIG_PNG } from "./helpers/signature-fixtures"

// FUT-10 batch 3 — the driver console's device manifest:
//  - the vehicle's device key authenticates (no session), wrong and unknown
//    keys answer identically, an inactive vehicle is refused like an unknown
//  - the manifest lists the routes the vehicle serves with their ACTIVE
//    students only (a withdrawn student is invisible) and the newest
//    handover records without the images
//  - the answer never echoes the device key.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const DRIVER_KEY = "manifest-test-key-0123456789abc"

let vehicleId = ""
let routeId = ""

const manifestBody = (over: Record<string, unknown> = {}) => ({ deviceKey: DRIVER_KEY, ...over })

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })

  await signInAs("SCHOOL_ADMIN")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Rider One", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room" },
  })
  await db.student.create({
    data: { id: "st2", schoolId: "school", studentNo: "S-0002", fullName: "Rider Two", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: "room" },
  })
  // A withdrawn student with an assignment — the manifest must not list them.
  await db.student.create({
    data: { id: "st3", schoolId: "school", studentNo: "S-0003", fullName: "Left Rider", gender: "MALE", dateOfBirth: DAY, status: "WITHDRAWN" },
  })

  const vehicle = await db.vehicle.create({
    data: { schoolId: "school", plateNo: "SA-24-MAN", driverKeyHash: createHash("sha256").update(DRIVER_KEY).digest("hex"), isActive: true, driverName: "Test Driver" },
  })
  vehicleId = vehicle.id
  const route = await db.transportRoute.create({
    data: { schoolId: "school", vehicleId: vehicle.id, name: "Route M", stops: JSON.stringify(["Gate", "Market"]), tripStartMorning: "00:00", tripEndMorning: "23:59" },
  })
  routeId = route.id
  await db.studentTransport.create({ data: { studentId: "st1", routeId: route.id, stopName: "Gate" } })
  await db.studentTransport.create({ data: { studentId: "st2", routeId: route.id, stopName: "Market" } })
  await db.studentTransport.create({ data: { studentId: "st3", routeId: route.id, stopName: "Gate" } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("POST /api/v1/transport/device/manifest", () => {
  test("the device key reads the manifest without any session", async () => {
    signOut()
    const res = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: manifestBody() })
    expect(res.status).toBe(200)
    expect(res.data.vehicle.plateNo).toBe("SA-24-MAN")
    expect(res.data.vehicle.driverName).toBe("Test Driver")
    expect(res.data.routes).toHaveLength(1)
    const route = res.data.routes[0]
    expect(route.id).toBe(routeId)
    expect(route.stops).toEqual(["Gate", "Market"])
    // Only the ACTIVE riders, with their stop.
    expect(route.students.map((s: { fullName: string }) => s.fullName)).toEqual(["Rider One", "Rider Two"])
    expect(route.students[0].stopName).toBe("Gate")
    expect(JSON.stringify(res.data)).not.toContain(DRIVER_KEY)
    // No signed images in the manifest — the family gets those.
    expect(JSON.stringify(res.data)).not.toContain("image/png")
  })

  test("a wrong key and an unknown key answer the same 401", async () => {
    signOut()
    const wrong = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: manifestBody({ deviceKey: "0".repeat(64) }) })
    const unknown = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: manifestBody({ deviceKey: "f".repeat(64) }) })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.error?.message).toBe(unknown.error?.message)
  })

  test("an inactive vehicle is refused like an unknown one", async () => {
    signOut()
    await db.vehicle.update({ where: { id: vehicleId }, data: { isActive: false } })
    const res = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: manifestBody() })
    expect(res.status).toBe(401)
    await db.vehicle.update({ where: { id: vehicleId }, data: { isActive: true } })
  })

  test("a handover recorded through /sign appears in the manifest, newest first", async () => {
    signOut()
    // The rider needs a guardian on the pickup list for the handover record.
    const guardian = await db.guardian.create({ data: { fullName: "Guardian One", phone: "+967700000009" } })
    const link = await db.studentGuardian.create({ data: { studentId: "st1", guardianId: guardian.id, isPrimary: true } })
    const sign = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: { driverKey: DRIVER_KEY, studentId: "st1", direction: "PICKUP", signedByName: "Guardian One", signatureData: SIG_PNG, stopName: "Gate", pickupPersonId: link.id },
    })
    if (sign.status !== 201) console.log("SIGN ERROR:", JSON.stringify(sign.error?.details ?? sign.error))
    expect(sign.status).toBe(201)

    const res = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: manifestBody() })
    expect(res.status).toBe(200)
    expect(res.data.handovers).toHaveLength(1)
    expect(res.data.handovers[0].studentName).toBe("Rider One")
    expect(res.data.handovers[0].direction).toBe("PICKUP")
    expect(res.data.handovers[0].signedByName).toBe("Guardian One")
    // The manifest is read-only — no capture fields on its records.
    expect(res.data.handovers[0].signatureData).toBeUndefined()
  })
})
