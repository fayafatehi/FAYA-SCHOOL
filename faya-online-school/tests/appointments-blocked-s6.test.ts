/**
 * S6.2 — a blocked guardian hears nothing about the child.
 *
 * Faults on safety/s5-money: GET appointments still lists the blocked child's
 * meetings (with the child's name); PATCH appointments/[id] still notifies the
 * blocked guardian and still lets them answer the meeting; PATCH
 * permission-requests/[id] still sends the blocked guardian a notice. The
 * staff member can still decide — only the blocked guardian hears nothing.
 * The fixture now carries a meeting for every family whose reason holds the
 * family's word, so the family-privacy sweep sees the surface too.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)
jest.mock("@/lib/push", () => ({ sendPushToUser: jest.fn().mockResolvedValue(0), vapidConfigured: () => false }))

import { call, createSchool, DAY, OTHER, type TestSchool } from "./helpers/school"
import { PATCH as guardiansPATCH } from "@/app/api/v1/students/[id]/guardians/route"
import { GET as appointmentsGET } from "@/app/api/v1/appointments/route"
import { PATCH as appointmentPATCH } from "@/app/api/v1/appointments/[id]/route"
import { PATCH as permissionPATCH } from "@/app/api/v1/permission-requests/[id]/route"
import { db } from "@/lib/prisma"

jest.setTimeout(240_000)

let s: TestSchool
let blockedMeetingId = ""
let ownMeetingId = ""
let blockedPermissionId = ""

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  await signInAs("SCHOOL_ADMIN")

  // Block the other family's guardian, through the real route, with a reason.
  await call(guardiansPATCH, "/x", {
    method: "PATCH",
    params: { id: s.other.studentId },
    body: { guardianId: s.other.guardianId, accessBlocked: true, blockedReason: "Recorded on the link only" },
  })

  // One meeting per family exists in the fixture; find the other family's one.
  const meetings = await db.appointment.findMany({ where: { parent: { id: s.other.parentUserId } } })
  blockedMeetingId = meetings[0].id
  const ownMeetings = await db.appointment.findMany({ where: { parent: { id: s.own.parentUserId } } })
  ownMeetingId = ownMeetings[0].id

  // An open permission request from the blocked guardian.
  const request = await db.permissionRequest.create({ data: { schoolId: s.schoolId, studentId: s.other.studentId, requestedById: s.other.parentUserId, details: `Pickup ${OTHER}` } })
  blockedPermissionId = request.id
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("S6.2 — the blocked guardian hears nothing about the child", () => {
  it("GET appointments hides the blocked child's meetings and keeps the rest", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    const res = await call(appointmentsGET, "/x")
    expect(res.status).toBe(200)
    expect(["the blocked child's meeting is gone", res.text.includes(blockedMeetingId)]).toEqual(["the blocked child's meeting is gone", false])
    expect(["the child's name is gone", res.text.includes(s.other.studentId)]).toEqual(["the child's name is gone", false])
    expect(["no wording about a block", /block|محظور/i.test(res.text)]).toEqual(["no wording about a block", false])
  })

  it("the blocked guardian cannot answer the meeting any more", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    const res = await call(appointmentPATCH, "/x", { method: "PATCH", params: { id: blockedMeetingId }, body: { status: "APPROVED" } })
    expect(["the blocked guardian cannot answer the meeting", res.status]).toEqual(["the blocked guardian cannot answer the meeting", 403])
    const row = await db.appointment.findUnique({ where: { id: blockedMeetingId } })
    expect(["the meeting itself did not move", row?.status]).toEqual(["the meeting itself did not move", "PENDING"])
  })

  it("the unblocked family still answers its own meeting after a reschedule", async () => {
    // An admin proposes a new time; the parent answers it, as the portal allows.
    await signInAs("SCHOOL_ADMIN")
    const moved = await call(appointmentPATCH, "/x", {
      method: "PATCH",
      params: { id: ownMeetingId },
      body: { status: "RESCHEDULED", proposedAt: new Date(DAY.getTime() + 2 * 86400000).toISOString() },
    })
    expect(["the teacher's side reschedules", moved.status]).toEqual(["the teacher's side reschedules", 200])
    await signInAs("PARENT", s.own.parentUserId)
    const res = await call(appointmentPATCH, "/x", { method: "PATCH", params: { id: ownMeetingId }, body: { status: "APPROVED" } })
    expect(["normal work continues", res.status]).toEqual(["normal work continues", 200])
  })

  it("a teacher's decision notifies the unblocked parent, not the blocked one", async () => {
    // Two fresh PENDING meetings, one per family, so the outcome of each
    // decision is measured on its own.
    const own = await db.appointment.create({
      data: { schoolId: s.schoolId, teacherId: s.teacherA.employeeId, parentId: s.own.parentUserId, studentId: s.own.studentId, preferredAt: new Date(DAY.getTime() + 3 * 86400000), reason: "Meeting OWN notice", status: "PENDING" },
    })
    const blocked = await db.appointment.create({
      data: { schoolId: s.schoolId, teacherId: s.teacherA.employeeId, parentId: s.other.parentUserId, studentId: s.other.studentId, preferredAt: new Date(DAY.getTime() + 3 * 86400000), reason: `Meeting ${OTHER} notice`, status: "PENDING" },
    })

    // The teacher decides the unblocked family's meeting: the notice goes out.
    await signInAs("TEACHER", s.teacherA.userId)
    const beforeOwn = await db.notification.count({ where: { userId: s.own.parentUserId } })
    await call(appointmentPATCH, "/x", { method: "PATCH", params: { id: own.id }, body: { status: "DECLINED" } })
    const afterOwn = await db.notification.count({ where: { userId: s.own.parentUserId } })
    expect(["the unblocked parent still hears", afterOwn > beforeOwn]).toEqual(["the unblocked parent still hears", true])

    // An admin decides the blocked family's meeting: the blocked guardian hears nothing.
    await signInAs("SCHOOL_ADMIN")
    const beforeBlocked = await db.notification.count({ where: { userId: s.other.parentUserId } })
    await call(appointmentPATCH, "/x", { method: "PATCH", params: { id: blocked.id }, body: { status: "APPROVED" } })
    const afterBlocked = await db.notification.count({ where: { userId: s.other.parentUserId } })
    expect(["the blocked guardian hears nothing", afterBlocked]).toEqual(["the blocked guardian hears nothing", beforeBlocked])
    const moved = await db.appointment.findUnique({ where: { id: blocked.id } })
    expect(["the staff member can still decide", moved?.status]).toEqual(["the staff member can still decide", "APPROVED"])
  })

  it("deciding the blocked guardian's permission request sends them no notice", async () => {
    await signInAs("SCHOOL_ADMIN")
    const before = await db.notification.count({ where: { userId: s.other.parentUserId } })
    const res = await call(permissionPATCH, "/x", { method: "PATCH", params: { id: blockedPermissionId }, body: { status: "APPROVED" } })
    expect(["the staff decision goes through", res.status]).toEqual(["the staff decision goes through", 200])
    const after = await db.notification.count({ where: { userId: s.other.parentUserId } })
    expect(["no notice to the blocked guardian", after]).toEqual(["no notice to the blocked guardian", before])
    const row = await db.permissionRequest.findUnique({ where: { id: blockedPermissionId } })
    expect(["the request carries the decision", row?.status]).toEqual(["the request carries the decision", "APPROVED"])
  })

  it("an unblocked guardian still receives the permission-request notice", async () => {
    const request = await db.permissionRequest.create({ data: { schoolId: s.schoolId, studentId: s.own.studentId, requestedById: s.own.parentUserId, details: "Early pickup" } })
    await signInAs("SCHOOL_ADMIN")
    const before = await db.notification.count({ where: { userId: s.own.parentUserId } })
    await call(permissionPATCH, "/x", { method: "PATCH", params: { id: request.id }, body: { status: "REJECTED" } })
    const after = await db.notification.count({ where: { userId: s.own.parentUserId } })
    expect(["the unblocked guardian still hears", after > before]).toEqual(["the unblocked guardian still hears", true])
  })
})

void DAY
