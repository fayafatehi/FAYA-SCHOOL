import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as signPOST } from "@/app/api/v1/transport/sign/route"
import { GET as signaturesGET } from "@/app/api/v1/transport/signatures/route"
import { clampCapturedAt, isSignatureDataUrl, HANDOVERS_LISTED } from "@/lib/transport-signatures"

// FUT-10 batch 2 — digital handover signatures:
//  - the device key authenticates the signature post (no session), wrong and
//    unknown keys answer identically, and a student not on THIS vehicle's
//    route (unknown, other school, no assignment) gets the same generic 403
//    so the endpoint cannot enumerate students
//  - the image must be a bounded PNG/SVG data URL; a lying clock is clamped
//  - reading is role-scoped: the school's newest for transport:read staff,
//    the children's own for parents, the student's own — the image is the
//    verbatim drawing and the device key never appears anywhere.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

// A real 1×1 PNG, base64 — the smallest image this endpoint accepts.
const SIG_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
const SIG_SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', "latin1").toString("base64")}`
const SIG_SVG_SCRIPT = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "latin1").toString("base64")}`

const DEVICE_KEY = "sign-test-key-0123456789abcdef"

let adminId = "", accountantId = "", teacherId = "", parentUserId = "", studentUserId = ""
let vehicleId = "", routeId = ""

const signBody = (over: Record<string, unknown> = {}) => ({ deviceKey: DEVICE_KEY, studentId: "st1", direction: "PICKUP", signedByName: "Guardian Name", signatureData: SIG_PNG, ...over })

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  await db.school.create({ data: { id: "school2", name: "S2", nameAr: "S2", code: "S2" } })
  await db.academicYear.create({ data: { id: "y", schoolId: "school", name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  accountantId = await signInAs("ACCOUNTANT")
  teacherId = await signInAs("TEACHER")
  studentUserId = await signInAs("STUDENT")
  await db.student.create({
    data: { id: "st1", schoolId: "school", studentNo: "S-0001", fullName: "Bus Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  await db.student.create({ data: { id: "st2", schoolId: "school", studentNo: "S-0002", fullName: "Walk Kid", gender: "FEMALE", dateOfBirth: DAY } })
  await db.student.create({ data: { id: "st3", schoolId: "school2", studentNo: "S2-0001", fullName: "Other School Kid", gender: "MALE", dateOfBirth: DAY } })
  parentUserId = await signInAs("PARENT")
  await db.guardian.create({ data: { userId: parentUserId, fullName: "Guardian", phone: "+967700000001" } })
  await db.studentGuardian.create({ data: { studentId: "st1", guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, isPrimary: true } })

  const vehicle = await db.vehicle.create({
    data: { schoolId: "school", plateNo: "SA-24-SIGN", deviceKey: DEVICE_KEY, isActive: true },
  })
  vehicleId = vehicle.id
  await db.vehicle.create({ data: { schoolId: "school", plateNo: "SA-24-DEAD", deviceKey: "dead-key-0123456789abcdef", isActive: false } })
  const route = await db.transportRoute.create({ data: { schoolId: "school", vehicleId: vehicle.id, name: "Route S" } })
  routeId = route.id
  await db.studentTransport.create({ data: { studentId: "st1", routeId: route.id, stopName: "Gate" } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("pure signature pieces", () => {
  const NOW = new Date("2026-12-01T08:00:00")

  test("a future clock is clamped inside the tolerance", () => {
    expect(clampCapturedAt(new Date(NOW.getTime() + 60_000), NOW).getTime()).toBe(NOW.getTime() + 60_000)
    expect(clampCapturedAt(new Date(NOW.getTime() + 60 * 60_000), NOW)).toEqual(NOW)
  })

  test("the image must be a PNG or SVG data URL", () => {
    expect(isSignatureDataUrl(SIG_PNG)).toBe(true)
    expect(isSignatureDataUrl(SIG_SVG)).toBe(true)
    expect(isSignatureDataUrl("data:text/html;base64,AAAA")).toBe(false)
    expect(isSignatureDataUrl("data:image/png;base64,not base64!")).toBe(false)
    expect(isSignatureDataUrl("data:image/png;base64,AAAA")).toBe(false) // too short to be an image
    expect(isSignatureDataUrl("")).toBe(false)
  })

  test("an SVG carrying a script is refused", () => {
    expect(isSignatureDataUrl(SIG_SVG_SCRIPT)).toBe(false)
  })
})

describe("POST /api/v1/transport/sign", () => {
  test("the device key posts a signature without any session", async () => {
    signOut()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ stopName: "Gate" }) })
    expect(res.status).toBe(201)
    expect(res.data.direction).toBe("PICKUP")
    const row = await db.transportHandoverSignature.findUniqueOrThrow({ where: { id: res.data.handoverId } })
    // The route, vehicle and school come from the assignment and the device,
    // not from the request.
    expect(row.routeId).toBe(routeId)
    expect(row.vehicleId).toBe(vehicleId)
    expect(row.schoolId).toBe("school")
    expect(row.signatureData).toBe(SIG_PNG)
    // The answer never echoes the device key.
    expect(JSON.stringify(res.data)).not.toContain(DEVICE_KEY)
  })

  test("a wrong key and an unknown key answer the same 401", async () => {
    signOut()
    const wrong = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody(), deviceKey: "0".repeat(64) } })
    const unknown = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody(), deviceKey: "f".repeat(64) } })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.error?.message).toBe(unknown.error?.message)
  })

  test("an inactive vehicle is refused like an unknown one", async () => {
    signOut()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: { ...signBody(), deviceKey: "dead-key-0123456789abcdef" } })
    expect(res.status).toBe(401)
  })

  test("a student without an assignment, an unknown id, and another school's student all get the same generic 403", async () => {
    signOut()
    const noAssignment = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ studentId: "st2" }) })
    const unknown = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ studentId: "no-such-student" }) })
    const otherSchool = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ studentId: "st3" }) })
    expect(noAssignment.status).toBe(403)
    expect(unknown.status).toBe(403)
    expect(otherSchool.status).toBe(403)
    expect(noAssignment.error?.message).toBe(unknown.error?.message)
    expect(otherSchool.error?.message).toBe(unknown.error?.message)
    const count = await db.transportHandoverSignature.count({ where: { studentId: { in: ["st2", "st3", "no-such-student"] } } })
    expect(count).toBe(0)
  })

  test("a malformed image, a script-carrying SVG, a bad direction and a missing name are refused", async () => {
    signOut()
    const junk = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ signatureData: "data:image/png;base64,AAAA" }) })
    const tooBig = await call(signPOST, "/api/v1/transport/sign", {
      method: "POST",
      body: signBody({ signatureData: `data:image/png;base64,${"A".repeat(60_100)}` }),
    })
    const script = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ signatureData: SIG_SVG_SCRIPT }) })
    const direction = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ direction: "VISIT" }) })
    const nameless = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ signedByName: "  " }) })
    expect(junk.status).toBe(422)
    expect(tooBig.status).toBe(422)
    expect(script.status).toBe(422)
    expect(direction.status).toBe(422)
    expect(nameless.status).toBe(422)
  })

  test("a device clock claiming tomorrow is clamped to now", async () => {
    signOut()
    const future = new Date(Date.now() + 6 * 60 * 60_000).toISOString()
    const res = await call(signPOST, "/api/v1/transport/sign", { method: "POST", body: signBody({ capturedAt: future }) })
    expect(res.status).toBe(201)
    const row = await db.transportHandoverSignature.findUniqueOrThrow({ where: { id: res.data.handoverId }, select: { capturedAt: true } })
    expect(row.capturedAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
  })

  // Rate limits are covered separately (the same pattern as the pings) —
  // driving 60 requests through the route here would slow every run.
  test("HANDOVERS_LISTED bounds the read list", () => {
    expect(HANDOVERS_LISTED).toBeGreaterThan(0)
    expect(HANDOVERS_LISTED).toBeLessThanOrEqual(100)
  })
})

describe("GET /api/v1/transport/signatures", () => {
  test("transport:read staff see the school's newest handovers, images included", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STAFF")
    expect(res.data.handovers.length).toBe(2)
    expect(res.data.handovers[0].capturedAt >= res.data.handovers[1].capturedAt).toBe(true)
    const h = res.data.handovers[0]
    expect(h.studentName).toBe("Bus Kid")
    expect(h.routeName).toBe("Route S")
    expect(h.plateNo).toBe("SA-24-SIGN")
    expect(h.signatureData).toBe(SIG_PNG)
    expect(JSON.stringify(res.data)).not.toContain(DEVICE_KEY)
  })

  test("an accountant holds transport:read and sees them too", async () => {
    await signInAs("ACCOUNTANT", accountantId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.handovers.length).toBe(2)
  })

  test("a teacher without transport:read is refused", async () => {
    await signInAs("TEACHER", teacherId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(403)
  })

  test("a parent sees only their child's handovers", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("PARENT")
    expect(res.data.handovers.length).toBe(2)
    expect(res.data.handovers.every((h: { studentName: string }) => h.studentName === "Bus Kid")).toBe(true)
  })

  test("a parent without any transport assignment gets an honest empty list", async () => {
    const other = await signInAs("PARENT")
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.handovers).toEqual([])
    await signInAs("PARENT", other)
  })

  test("a student sees their own handovers", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(200)
    expect(res.data.role).toBe("STUDENT")
    expect(res.data.handovers.length).toBe(2)
  })

  test("an unauthenticated caller is refused", async () => {
    signOut()
    const res = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(res.status).toBe(401)
    await signInAs("SCHOOL_ADMIN", adminId)
  })
})
