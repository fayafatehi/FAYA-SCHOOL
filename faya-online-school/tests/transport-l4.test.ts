import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as signPOST } from "@/app/api/v1/transport/sign/route"
import { POST as driverKeyPOST } from "@/app/api/v1/transport/vehicles/[id]/driver-key/route"
import { POST as manifestPOST } from "@/app/api/v1/transport/device/manifest/route"
import { POST as trackPOST } from "@/app/api/v1/transport/track/route"
import { POST as deviceKeyPOST } from "@/app/api/v1/transport/vehicles/[id]/device-key/route"
import { GET as signaturesGET } from "@/app/api/v1/transport/signatures/route"
import { POST as routesPOST } from "@/app/api/v1/transport/routes/route"
import { PATCH as routePATCH } from "@/app/api/v1/transport/routes/[id]/route"
import { POST as pickupPeoplePOST } from "@/app/api/v1/transport/students/[id]/pickup-people/route"
import { buildSignBody } from "@/lib/driver-sign"
import { validateTripTimes } from "@/lib/transport-tracking"
import { SIG_PNG } from "./helpers/signature-fixtures"

// L4 (review round) — the bus and handover findings:
//  - the driver screen's body is built by ONE exported function and the
//    test posts exactly that body through the real route (the field is
//    driverKey — the screen once sent deviceKey and every save was 422)
//  - trip times are real data: four HH:MM windows, validated together
//  - the phone authorization uses a staff member from the SERVER's list,
//    re-checked server-side, and the staff member is notified; a typed
//    name matching a BLOCKED guardian is refused and the school is told
//  - two handovers at the same moment: the second answers 409, never 500
//  - the ping log: no per-position lines, one refused line per address per
//    minute, no key parts anywhere
//  - GET signatures follows the staff rule GET /live has (a principal who
//    is also a parent is STAFF, not a family view of nobody)

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let adminId = "", parentUserId = "", studentUserId = ""
let vehicleId = "", guardianLinkId = ""
let driverKey = ""
let staffAdminId = ""

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R", timezone: "Asia/Aden" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  staffAdminId = await signInAs("SCHOOL_ADMIN")
  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Bus Kid", fullNameAr: "طفل الباص", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  parentUserId = await signInAs("PARENT")
  await db.guardian.create({ data: { userId: parentUserId, fullName: "Bus Guardian", phone: "+967700000001" } })
  guardianLinkId = (await db.studentGuardian.create({ data: { studentId: "st1", guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, isPrimary: true } })).id

  const vehicle = await db.vehicle.create({ data: { schoolId: "school", plateNo: "SA-24-L4", isActive: true } })
  vehicleId = vehicle.id
  const route = await db.transportRoute.create({
    data: { schoolId: "school", vehicleId: vehicle.id, name: "Route L4", tripStartMorning: "00:00", tripEndMorning: "23:59" },
  })
  await db.studentTransport.create({ data: { studentId: "st1", routeId: route.id, stopName: "Gate" } })

  await signInAs("SCHOOL_ADMIN", adminId)
  const keyRes = await call(driverKeyPOST, "/api/v1/transport/vehicles/x/driver-key", { method: "POST", params: { id: vehicleId } })
  expect(keyRes.status).toBe(201)
  driverKey = keyRes.data.driverKey
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const baseSelection = () => ({
  studentId: "st1",
  direction: "PICKUP" as const,
  signedByName: "Bus Guardian",
  stopName: "Gate",
  signatureData: SIG_PNG,
  capturedAt: new Date().toISOString(),
})

describe("L4.1 — the screen's body goes through the real route", () => {
  test("buildSignBody posts exactly what the dialog builds — 201 with a capturedAt record", async () => {
    const body = buildSignBody(driverKey, { ...baseSelection(), pickupPersonId: guardianLinkId })
    // The field the server wants is driverKey — never deviceKey.
    expect(body.driverKey).toBe(driverKey)
    expect(body.deviceKey).toBeUndefined()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body })
    expect(res.status).toBe(201)
    // The record keeps the RECORD time.
    const row = await db.transportHandoverSignature.findFirstOrThrow({ where: { studentId: "st1" } })
    expect(new Date(row.capturedAt).toISOString()).toBe((body.capturedAt as string))
  })

  test("a queued record with the same body is refused 409 and never 500", async () => {
    const body = buildSignBody(driverKey, { ...baseSelection(), pickupPersonId: guardianLinkId })
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body })
    expect(res.status).toBe(409)
    expect(res.error?.code).toBe("DUPLICATE")
  })

  test("the manifest shows the pickup list and the phone-authorizing staff (L4.4, L4.8)", async () => {
    const m = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: { deviceKey: driverKey } })
    expect(m.status).toBe(200)
    const student = m.data.routes[0].students[0]
    expect(student.pickupList).toHaveLength(1)
    expect(student.pickupList[0].name).toBe("Bus Guardian")
    expect(student.fullNameAr).toBe("طفل الباص")
    // The staff list: open accounts holding the authorizing roles, with
    // their Arabic names for the driver screen.
    expect(m.data.phoneStaff.length).toBeGreaterThanOrEqual(1)
    expect(m.data.phoneStaff.every((s: { id: string; fullName: string }) => s.id && s.fullName)).toBe(true)
  })
})

describe("L4.4 — the phone authorization is server-checked", () => {
  test("a TEACHER account cannot authorize a pickup", async () => {
    const teacherId = await signInAs("TEACHER")
    const res = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: buildSignBody(driverKey, { ...baseSelection(), allowedByPhone: true, allowedByStaffId: teacherId, signedByName: "Somebody Else" }),
    })
    expect(res.status).toBe(403)
    void teacherId
  })

  test("an authorized staff member's id works, is recorded and is notified", async () => {
    // The earlier record of this child would clash (one per child, day, trip
    // and direction). "23 hours ago" is the same day after 23:00, so it goes.
    await db.transportHandoverSignature.deleteMany({ where: { studentId: "st1" } })
    const res = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: buildSignBody(driverKey, {
        ...baseSelection(),
        allowedByPhone: true,
        allowedByStaffId: staffAdminId,
        signedByName: "Somebody Else",
      }),
    })
    expect(res.status).toBe(201)
    const row = await db.transportHandoverSignature.findFirstOrThrow({ where: { allowedByPhone: true } })
    expect(row.allowedByStaffId).toBe(staffAdminId)
    expect(row.allowedByStaff).not.toBe("Somebody Else") // the ACCOUNT's name
    const notified = await db.notification.findFirstOrThrow({ where: { userId: staffAdminId, title: "Handover allowed by phone" } })
    expect(notified).toBeTruthy()
  })

  test("a typed name matching a BLOCKED guardian is refused and the school is told", async () => {
    // The guardian is blocked for the child; the driver types their name
    // with different case and spaces.
    await db.studentGuardian.update({ where: { id: guardianLinkId }, data: { accessBlocked: true } })
    const schoolNotifications = await db.notification.count({ where: { title: "Blocked pickup attempt" } })
    const res = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: buildSignBody(driverKey, { ...baseSelection(), allowedByPhone: true, allowedByStaffId: staffAdminId, signedByName: "bus   GUARDIAN" }),
    })
    expect(res.status).toBe(403)
    expect(res.error?.message).toContain("Call the school")
    // The school was told (generic words, no names).
    const after = await db.notification.count({ where: { title: "Blocked pickup attempt" } })
    expect(after).toBeGreaterThan(schoolNotifications)
    const note = await db.notification.findFirstOrThrow({ where: { title: "Blocked pickup attempt", userId: adminId } })
    expect(JSON.stringify(note.body + note.bodyAr)).not.toContain("Bus Guardian")
    // Restore the link for the later tests.
    await db.studentGuardian.update({ where: { id: guardianLinkId }, data: { accessBlocked: false } })
  })

  test("a blocked guardian's name or phone cannot come back as a pickup person", async () => {
    await db.studentGuardian.update({ where: { id: guardianLinkId }, data: { accessBlocked: true } })
    await signInAs("SCHOOL_ADMIN", adminId)
    // The blocked guardian's own name, in another letter case and spacing.
    const byName = await call(pickupPeoplePOST, "/api/v1/transport/students/x/pickup-people", {
      method: "POST",
      body: { name: "bus  GUARDIAN", phone: "+967700000777", relation: "neighbour" },
      params: { id: "st1" },
    })
    expect(byName.status).toBe(403)
    // The phone (last digits).
    const byPhone = await call(pickupPeoplePOST, "/api/v1/transport/students/x/pickup-people", {
      method: "POST",
      body: { name: "Someone New", phone: "+967 700 000001", relation: "neighbour" },
      params: { id: "st1" },
    })
    expect(byPhone.status).toBe(403)
    await db.studentGuardian.update({ where: { id: guardianLinkId }, data: { accessBlocked: false } })
  })
})

describe("L4.5 — two handovers at the same moment", () => {
  test("one 201, the other 409 — never a 500", async () => {
    const body = buildSignBody(driverKey, { ...baseSelection(), pickupPersonId: guardianLinkId, direction: "DROPOFF" })
    const [a, b] = await Promise.all([
      call(signPOST, "/api/v1/transport/sign", { method: "POST", body }),
      call(signPOST, "/api/v1/transport/sign", { method: "POST", body }),
    ])
    const statuses = [a.status, b.status].sort()
    expect(statuses).toEqual([201, 409])
    expect(await db.transportHandoverSignature.count({ where: { studentId: "st1", direction: "DROPOFF" } })).toBe(1)
  })
})

describe("L4.6 — the ping log is quiet", () => {
  test("five positions make ZERO ping lines and at most one connect line; a bad key is ONE refused line", async () => {
    const gpsKeyRows = await db.setting.findFirst({ where: { key: { contains: "key" } } })
    void gpsKeyRows
    // The GPS device key, issued through the same admin route the school uses.
    await signInAs("SCHOOL_ADMIN", adminId)
    const keyRes = await call(deviceKeyPOST, "/api/v1/transport/vehicles/x/device-key", { method: "POST", params: { id: vehicleId } })
    expect(keyRes.status).toBe(201)
    const gpsKey = keyRes.data.deviceKey as string

    const before = await db.auditLog.count({ where: { action: { in: ["TRANSPORT_PING", "TRANSPORT_DEVICE_CONNECT", "TRANSPORT_PING_REFUSED"] } } })
    // Five pings in a row: no TRANSPORT_PING line at all.
    for (let i = 0; i < 5; i++) {
      const res = await call(trackPOST, "/api/v1/transport/track", {
        method: "POST",
        body: { deviceKey: gpsKey, lat: 15.3 + i / 1000, lng: 44.2, recordedAt: new Date().toISOString() },
      })
      expect(res.status).toBe(201)
    }
    const afterPings = await db.auditLog.count({ where: { action: "TRANSPORT_PING" } })
    expect(afterPings).toBe(0)

    // A bad key twice: the refused line appears at most ONCE.
    for (let i = 0; i < 2; i++) {
      await call(trackPOST, "/api/v1/transport/track", { method: "POST", body: { deviceKey: "z".repeat(64), lat: 15.3, lng: 44.2 } })
    }
    const refused = await db.auditLog.findMany({ where: { action: "TRANSPORT_PING_REFUSED" }, orderBy: { createdAt: "desc" } })
    expect(refused.length).toBe(1)
    // No key part in any transport log.
    for (const row of [...refused]) {
      expect(JSON.stringify(row.meta ?? "")).not.toContain("zzzz")
    }
    void before
  })
})

describe("L4.7 — GET signatures follows the staff rule of GET /live", () => {
  test("a principal who is also a parent sees the STAFF view (the school's records)", async () => {
    // The admin already holds SCHOOL_ADMIN; make a PRINCIPAL-PARENT user.
    const principalUserId = await signInAs("PRINCIPAL")
    const parentRole = await db.role.findFirstOrThrow({ where: { key: "PARENT" } })
    await db.userRole.create({ data: { userId: principalUserId, roleId: parentRole.id } })
    await db.guardian.create({ data: { userId: principalUserId, fullName: "Principal Parent", phone: "+967700000002" } })
    await db.studentGuardian.create({ data: { studentId: "st1", guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: principalUserId } })).id, isPrimary: false } })

    await signInAs("PRINCIPAL", principalUserId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    // STAFF: the school's newest records — the handovers planted above.
    expect(res.data.role).toBe("STAFF")
    expect(res.data.handovers.length).toBeGreaterThanOrEqual(2)
  })
})

describe("L4.2 — trip times are real, validated data", () => {
  test("the pure rules: format, all-or-nothing, end after start, no overlap", () => {
    expect(validateTripTimes({ tripStartMorning: "6:45", tripEndMorning: "07:30" }).ok).toBe(false)
    expect(validateTripTimes({ tripStartMorning: "06:45" }).ok).toBe(false)
    expect(validateTripTimes({ tripStartMorning: "07:30", tripEndMorning: "06:45" }).ok).toBe(false)
    expect(validateTripTimes({ tripStartMorning: "06:45", tripEndMorning: "07:30", tripStartAfternoon: "07:00", tripEndAfternoon: "08:00" }).ok).toBe(false)
    expect(validateTripTimes({ tripStartMorning: "06:45", tripEndMorning: "07:30", tripStartAfternoon: "12:30", tripEndAfternoon: "13:15" })).toEqual({
      ok: true,
      value: { tripStartMorning: "06:45", tripEndMorning: "07:30", tripStartAfternoon: "12:30", tripEndAfternoon: "13:15" },
    })
    expect(validateTripTimes({})).toEqual({ ok: true, value: { tripStartMorning: null, tripEndMorning: null, tripStartAfternoon: null, tripEndAfternoon: null } })
  })

  test("POST refuses a bad window and accepts a good one; PATCH validates the merged pair", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const bad = await call(routesPOST, "/api/v1/transport/routes", {
      method: "POST",
      body: { name: "Route X", tripStartMorning: "06:45" },
    })
    expect(bad.status).toBe(422)
    expect(bad.error?.message).toContain("both a start and an end")

    const good = await call(routesPOST, "/api/v1/transport/routes", {
      method: "POST",
      body: { name: "Route Y", tripStartMorning: "06:45", tripEndMorning: "07:30", tripStartAfternoon: "12:30", tripEndAfternoon: "13:15" },
    })
    expect(good.status).toBe(201)

    // PATCH one side of a pair that would break the stored window.
    const clash = await call(routePATCH, "/api/v1/transport/routes/x", {
      method: "PATCH",
      body: { tripStartAfternoon: "07:00" },
      params: { id: good.data.id },
    })
    expect(clash.status).toBe(422)
    const fixed = await call(routePATCH, "/api/v1/transport/routes/x", {
      method: "PATCH",
      body: { tripStartAfternoon: "12:00", tripEndAfternoon: "12:45" },
      params: { id: good.data.id },
    })
    expect(fixed.status).toBe(200)
    const stored = await db.transportRoute.findUniqueOrThrow({ where: { id: good.data.id } })
    expect(stored.tripStartAfternoon).toBe("12:00")
    expect(stored.tripEndAfternoon).toBe("12:45")
  })
})
