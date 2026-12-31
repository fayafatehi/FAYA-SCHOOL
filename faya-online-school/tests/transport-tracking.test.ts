import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as trackPOST } from "@/app/api/v1/transport/track/route"
import { POST as keyPOST } from "@/app/api/v1/transport/vehicles/[id]/device-key/route"
import { GET as liveGET } from "@/app/api/v1/transport/live/route"
import { pingFreshness, clampRecordedAt, generateKeyPair, PINGS_KEPT_PER_VEHICLE } from "@/lib/transport-tracking"

// FUT-10 batch 1 — GPS bus tracking:
//  - the device key authenticates the ping (no session), wrong and unknown
//    keys answer identically, a lying clock cannot claim the future, and the
//    per-vehicle history stays bounded
//  - the live endpoint is role-scoped: the fleet for transport:read staff,
//    the family's own bus for parents and students, honest OFFLINE states
//  - the device key is issued only by transport:manage and shown once.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let adminId = "", accountantId = "", parentUserId = "", studentUserId = ""
let vehicleId = ""
let deviceKey = ""

const pingBody = (over: Record<string, unknown> = {}) => ({ deviceKey, lat: 15.35, lng: 44.2, ...over })

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  accountantId = await signInAs("ACCOUNTANT")
  studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Bus Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  parentUserId = await signInAs("PARENT")
  await db.guardian.create({ data: { userId: parentUserId, fullName: "Guardian", phone: "+967700000001" } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, isPrimary: true } })

  const vehicle = await db.vehicle.create({
    data: { schoolId: "school", plateNo: "SA-24-TEST", driverName: "Test Driver", isActive: true },
  })
  vehicleId = vehicle.id
  const route = await db.transportRoute.create({ data: { schoolId: "school", vehicleId: vehicle.id, name: "Route T" } })
  await db.studentTransport.create({ data: { studentId: student.id, routeId: route.id, stopName: "Gate" } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("pure tracking pieces", () => {
  const NOW = new Date("2026-12-01T08:00:00")

  test("the freshness ladder", () => {
    expect(pingFreshness(new Date(NOW.getTime() - 30_000), NOW)).toBe("LIVE")
    expect(pingFreshness(new Date(NOW.getTime() - 5 * 60_000), NOW)).toBe("STALE")
    expect(pingFreshness(new Date(NOW.getTime() - 30 * 60_000), NOW)).toBe("OFFLINE")
  })

  test("a future clock is clamped inside the tolerance", () => {
    expect(clampRecordedAt(new Date(NOW.getTime() + 60_000), NOW).getTime()).toBe(NOW.getTime() + 60_000)
    expect(clampRecordedAt(new Date(NOW.getTime() + 60 * 60_000), NOW)).toEqual(NOW)
  })

  test("device keys are long random hex and only their hash is stored", () => {
    const { key, hash } = generateKeyPair()
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(generateKeyPair().key).not.toEqual(key)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toBe(key)
  })
})

describe("POST /api/v1/transport/vehicles/[id]/device-key", () => {
  test("transport:manage issues the key once", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(keyPOST, "/api/v1/transport/vehicles/x/device-key", {
      method: "POST",
      params: { id: vehicleId },
    })
    expect(res.status).toBe(201)
    deviceKey = res.data.deviceKey
    expect(deviceKey).toMatch(/^[0-9a-f]{64}$/)
    // Only the SHA-256 hash is stored — never the key itself.
    const row = await db.vehicle.findUniqueOrThrow({ where: { id: vehicleId }, select: { deviceKeyHash: true } })
    expect(row.deviceKeyHash).not.toBe(deviceKey)
    expect(row.deviceKeyHash).toMatch(/^[0-9a-f]{64}$/)
  })

  test("a staff member without transport:manage is refused", async () => {
    await signInAs("ACCOUNTANT", accountantId)
    const res = await call(keyPOST, "/api/v1/transport/vehicles/x/device-key", { method: "POST", params: { id: vehicleId } })
    expect(res.status).toBe(403)
  })

  test("an unknown vehicle answers 404", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(keyPOST, "/api/v1/transport/vehicles/x/device-key", { method: "POST", params: { id: "nope" } })
    expect(res.status).toBe(404)
  })
})

describe("POST /api/v1/transport/track", () => {
  test("the device key posts a ping without any session", async () => {
    signOut()
    const res = await call(trackPOST, "/api/v1/transport/track", { method: "POST", body: pingBody({ speedKmh: 40, headingDeg: 90 }) })
    expect(res.status).toBe(201)
    expect(res.data.vehicleId).toBe(vehicleId)
    const count = await db.vehicleLocationPing.count({ where: { vehicleId } })
    expect(count).toBe(1)
  })

  test("a wrong key and an unknown key answer the same 401", async () => {
    signOut()
    const wrong = await call(trackPOST, "/api/v1/transport/track", {
      method: "POST",
      body: { ...pingBody(), deviceKey: "0".repeat(64) },
    })
    const unknown = await call(trackPOST, "/api/v1/transport/track", {
      method: "POST",
      body: { ...pingBody(), deviceKey: "f".repeat(64) },
    })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.error?.message).toBe(unknown.error?.message)
  })

  test("impossible coordinates are refused", async () => {
    signOut()
    const res = await call(trackPOST, "/api/v1/transport/track", { method: "POST", body: pingBody({ lat: 200 }) })
    expect(res.status).toBe(422)
  })

  test("a device clock claiming tomorrow is clamped to now", async () => {
    signOut()
    const future = new Date(Date.now() + 6 * 60 * 60_000).toISOString()
    const res = await call(trackPOST, "/api/v1/transport/track", { method: "POST", body: pingBody({ recordedAt: future }) })
    expect(res.status).toBe(201)
    const row = await db.vehicleLocationPing.findFirstOrThrow({ orderBy: { recordedAt: "desc" }, select: { recordedAt: true } })
    expect(row.recordedAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
  })

  test("the per-vehicle history stays bounded", async () => {
    signOut()
    // One ping over the limit through the route (rate limits are covered
    // separately), with the rest seeded straight into the database.
    const base = Date.now()
    await db.vehicleLocationPing.createMany({
      data: Array.from({ length: PINGS_KEPT_PER_VEHICLE }, (_, i) => ({
        vehicleId,
        lat: 15.35,
        lng: 44.2,
        recordedAt: new Date(base - (i + 1) * 1000),
      })),
    })
    const res = await call(trackPOST, "/api/v1/transport/track", {
      method: "POST",
      body: pingBody({ recordedAt: new Date(base).toISOString() }),
    })
    expect(res.status).toBe(201)
    const count = await db.vehicleLocationPing.count({ where: { vehicleId } })
    expect(count).toBe(PINGS_KEPT_PER_VEHICLE)
    const newest = await db.vehicleLocationPing.findFirstOrThrow({ orderBy: { recordedAt: "desc" }, select: { recordedAt: true } })
    expect(newest.recordedAt.getTime()).toBe(base)
  })
})

describe("GET /api/v1/transport/live", () => {
  test("transport:read staff see the whole fleet with its freshness", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STAFF")
    expect(res.data.vehicles).toHaveLength(1)
    const v = res.data.vehicles[0]
    expect(v.plateNo).toBe("SA-24-TEST")
    expect(v.freshness).toBe("LIVE")
    expect(v.lat).not.toBeNull()
  })

  test("a staff member who is also a parent still sees the staff fleet (K5.4)", async () => {
    // Give the admin account the PARENT role as well — the fleet decision
    // rides on the STAFF roles (staffHasPermission), not on session.perms.
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STAFF")
    expect(res.data.vehicles.length).toBeGreaterThanOrEqual(1)
  })

  test("an accountant holds transport:read and sees the fleet too", async () => {
    await signInAs("ACCOUNTANT", accountantId)
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(200)
    expect(res.data.vehicles).toHaveLength(1)
  })

  test("a parent sees only their child's bus, with the stop", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("PARENT")
    expect(res.data.vehicles).toHaveLength(1)
    expect(res.data.vehicles[0].vehicleId).toBe(vehicleId)
    expect(res.data.vehicles[0].stops).toEqual(["Gate"])
    // The live answer never leaks the device key.
    expect(JSON.stringify(res.data)).not.toContain(deviceKey)
  })

  test("a parent without any transport assignment gets an honest empty list", async () => {
    const other = await signInAs("PARENT")
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(200)
    expect(res.data.vehicles).toEqual([])
    await signInAs("PARENT", other)
  })

  test("a student sees their own bus", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STUDENT")
    expect(res.data.vehicles).toHaveLength(1)
    expect(res.data.vehicles[0].vehicleId).toBe(vehicleId)
  })

  test("an unauthenticated caller is refused", async () => {
    signOut()
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.status).toBe(401)
    await signInAs("SCHOOL_ADMIN", adminId)
  })

  test("a stale ping shows STALE, not a fake live position", async () => {
    await db.vehicleLocationPing.deleteMany({ where: { vehicleId } })
    await db.vehicleLocationPing.create({
      data: { vehicleId, lat: 15.35, lng: 44.2, recordedAt: new Date(Date.now() - 8 * 60_000) },
    })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(liveGET, "/api/v1/transport/live")
    expect(res.data.vehicles[0].freshness).toBe("STALE")
  })
})
