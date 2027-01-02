/**
 * S2 — the school can block a guardian, and it works everywhere.
 *
 * Fault on e3f76dc: custody (SOLE / JOINT / NONE) is only a note. There is no
 * way to stop a guardian from reading a child or from receiving notices about
 * that child. Every test here first tries the real block route (PATCH
 * students/[id]/guardians with accessBlocked) and then checks real routes:
 * on e3f76dc the block cannot happen, so the child stays readable and the
 * notices still go out — those failures ARE the fault, shown below.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

// The broadcast route pulls in the web-push loader, which cannot run under
// the test transform. The IN_APP path under test never touches it.
jest.mock("@/lib/push", () => ({ sendPushToUser: jest.fn().mockResolvedValue(0), vapidConfigured: () => false }))

import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { PATCH as guardiansPATCH } from "@/app/api/v1/students/[id]/guardians/route"
import { GET as studentsGET } from "@/app/api/v1/students/[id]/route"
import { POST as disciplinePOST } from "@/app/api/v1/students/[id]/discipline/route"
import { PATCH as absencePATCH } from "@/app/api/v1/attendance/absences/[id]/route"
import { PATCH as submissionPATCH } from "@/app/api/v1/assignments/[id]/submissions/[studentId]/route"
import { POST as broadcastPOST } from "@/app/api/v1/notify/broadcast/route"
import { GET as contactsGET } from "@/app/api/v1/messages/contacts/route"
import { GET as portalSummaryGET } from "@/app/api/v1/portal/summary/route"
import { db } from "@/lib/prisma"

jest.setTimeout(180_000)

let s: TestSchool
let siblingId = ""
let siblingBeforeBroadcast = false

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  await signInAs("SCHOOL_ADMIN")
  // Block the other family's guardian from their child — through the real
  // route, with the required reason.
  await call(guardiansPATCH, "/x", {
    method: "PATCH",
    params: { id: s.other.studentId },
    body: { guardianId: s.other.guardianId, accessBlocked: true, blockedReason: "Recorded on the link only" },
  })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const guardianUserNotifications = () =>
  db.notification.count({ where: { userId: s.other.parentUserId } })

describe("S2f — the blocked guardian sees the child disappear, with no message about a block", () => {
  it("the block route stores the flag on the link", async () => {
    const link = await db.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: s.other.studentId, guardianId: s.other.guardianId } } })
    expect(["blocked flag stored", link?.accessBlocked]).toEqual(["blocked flag stored", true])
  })

  it("portal/summary stays 200 with no child and no wording about blocking", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    const res = await call(portalSummaryGET, "/x")
    expect(["portal/summary for a blocked guardian", res.status]).toEqual(["portal/summary for a blocked guardian", 200])
    expect(["the blocked child is gone", res.text.includes(s.other.studentId)]).toEqual(["the blocked child is gone", false])
    expect(["no wording about a block", /block|محظور|إيقاف/i.test(res.text)]).toEqual(["no wording about a block", false])
  })

  it("students/[id] refuses the blocked child with the normal family refusal", async () => {
    await signInAs("PARENT", s.other.parentUserId)
    const res = await call(studentsGET, "/x", { params: { id: s.other.studentId } })
    expect(["students/[id] for the blocked child", res.status]).toEqual(["students/[id] for the blocked child", 403])
    expect(["the refusal says nothing about a block", /block|محظور/i.test(res.text)]).toEqual(["the refusal says nothing about a block", false])
  })
})

describe("S2e — the block switch needs a reason, and the reason follows the permission", () => {
  it("refuses a block without a reason", async () => {
    await signInAs("SCHOOL_ADMIN")
    const res = await call(guardiansPATCH, "/x", {
      method: "PATCH",
      params: { id: s.other.studentId },
      body: { guardianId: s.other.guardianId, accessBlocked: true },
    })
    expect(["block without a reason", res.status]).toEqual(["block without a reason", 422])
  })

  it("unblocking clears the reason, the time and the blocker", async () => {
    await signInAs("SCHOOL_ADMIN")
    expect((await call(guardiansPATCH, "/x", { method: "PATCH", params: { id: s.other.studentId }, body: { guardianId: s.other.guardianId, accessBlocked: false } })).status).toBe(200)
    const link = await db.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: s.other.studentId, guardianId: s.other.guardianId } } })
    expect(["cleared", [link?.accessBlocked, link?.blockedReason, link?.blockedAt, link?.blockedById]]).toEqual(["cleared", [false, null, null, null]])
    // Block again for the notice tests below.
    await call(guardiansPATCH, "/x", { method: "PATCH", params: { id: s.other.studentId }, body: { guardianId: s.other.guardianId, accessBlocked: true, blockedReason: "Recorded on the link only" } })
  })

  it("the audit log records THAT access changed, never the reason", async () => {
    await signInAs("SCHOOL_ADMIN")
    await call(guardiansPATCH, "/x", { method: "PATCH", params: { id: s.other.studentId }, body: { guardianId: s.other.guardianId, accessBlocked: false } })
    await call(guardiansPATCH, "/x", { method: "PATCH", params: { id: s.other.studentId }, body: { guardianId: s.other.guardianId, accessBlocked: true, blockedReason: "Court order — private" } })
    const entries = await db.auditLog.findMany({ where: { entity: "StudentGuardian", entityId: { not: null } }, orderBy: { createdAt: "desc" }, take: 3 })
    expect(entries.length).toBeGreaterThan(0)
    for (const e of entries) {
      expect([e.entityId, JSON.stringify(e.meta ?? "").includes("Court order")]).toEqual([e.entityId, false])
    }
    expect((await db.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: s.other.studentId, guardianId: s.other.guardianId } } }))?.blockedReason).toContain("Court order")
  })
})

describe("S2c — nothing about the blocked child reaches the blocked guardian", () => {
  it("no discipline notice", async () => {
    const before = await guardianUserNotifications()
    await signInAs("SCHOOL_ADMIN")
    const res = await call(disciplinePOST, "/x", {
      method: "POST",
      params: { id: s.other.studentId },
      body: { date: "2026-12-01", severity: "MODERATE", category: "DISRUPTION", description: "Incident for the blocked-guardian test", parentNotified: true },
    })
    expect(["discipline record with parentNotified", res.status]).toEqual(["discipline record with parentNotified", 201])
    expect(["blocked guardian received the discipline notice", (await guardianUserNotifications()) - before]).toEqual(["blocked guardian received the discipline notice", 0])
  })

  it("no homework feedback notice", async () => {
    const before = await guardianUserNotifications()
    await signInAs("SCHOOL_ADMIN")
    // A teacher's route: guard() checks the real role, so sign in as the teacher.
    await signInAs("TEACHER", s.teacherA.userId)
    const res = await call(submissionPATCH, "/x", {
      method: "PATCH",
      params: { id: s.assignmentId, studentId: s.other.studentId },
      body: { score: 8, feedback: "Graded for the blocked-guardian test" },
    })
    expect(["homework feedback saved", res.status]).toEqual(["homework feedback saved", 200])
    expect(["blocked guardian received the homework notice", (await guardianUserNotifications()) - before]).toEqual(["blocked guardian received the homework notice", 0])
  })

  it("no absence decision notice", async () => {
    const before = await guardianUserNotifications()
    await signInAs("SCHOOL_ADMIN")
    const record = await db.attendanceRecord.findFirstOrThrow({ where: { studentId: s.other.studentId, approvalStatus: "PENDING" } })
    const res = await call(absencePATCH, "/x", { method: "PATCH", params: { id: record.id }, body: { decision: "APPROVED", reason: "Excused for the test" } })
    expect(["absence decided", res.status]).toEqual(["absence decided", 200])
    expect(["blocked guardian received the absence notice", (await guardianUserNotifications()) - before]).toEqual(["blocked guardian received the absence notice", 0])
  })

  it("no hand-sent mail to all parents while the block is their only child; delivered again once an unblocked child exists", async () => {
    await signInAs("SCHOOL_ADMIN")
    const before = await guardianUserNotifications()
    const send = () =>
      call(broadcastPOST, "/x", {
        method: "POST",
        body: { messageId: "blocked-broadcast-1", audience: "ALL_PARENTS", channels: ["IN_APP"], messageEn: "A message for every parent", messageAr: "رسالة لكل أولياء الأمور" },
      })
    expect(["broadcast to all parents", (await send()).status]).toEqual(["broadcast to all parents", 201])
    expect(["blocked-only guardian received the all-parents mail", (await guardianUserNotifications()) - before]).toEqual(["blocked-only guardian received the all-parents mail", 0])

    // Enroll-style: the same guardian gains a second child whose link is NOT
    // blocked (a new link starts unblocked and the block never moves).
    const student = await db.student.create({
      data: { schoolId: s.schoolId, studentNo: "NO-ZSIB", fullName: "ZSIBLING", fullNameAr: "ZSIBLING", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId },
    })
    await db.enrollment.create({ data: { studentId: student.id, classRoomId: s.classRoomId, academicYearId: s.yearId } })
    await db.studentGuardian.create({ data: { studentId: student.id, guardianId: s.other.guardianId, isPrimary: false } })
    siblingId = student.id
    siblingBeforeBroadcast = true

    const before2 = await guardianUserNotifications()
    expect(["second broadcast", (await send()).status]).toEqual(["second broadcast", 201])
    expect(["guardian reached again through the unblocked child", (await guardianUserNotifications()) - before2]).toEqual(["guardian reached again through the unblocked child", 1])
    // And the first child's block is untouched.
    const link = await db.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: s.other.studentId, guardianId: s.other.guardianId } } })
    expect(["block survives the sibling enrollment", link?.accessBlocked]).toEqual(["block survives the sibling enrollment", true])
  })

  it("teacher contacts exclude the guardian through the blocked child and include them through an unblocked one", async () => {
    expect(siblingBeforeBroadcast).toBe(true)
    await signInAs("TEACHER", s.teacherA.userId)

    // The sibling sits in the teacher's class right now, so the guardian is
    // reachable THROUGH the sibling even though the first child is blocked.
    const withSibling = await call(contactsGET, "/x")
    expect(withSibling.status).toBe(200)
    const contactable = (res: { data: { items: { id: string }[] } }) => res.data.items.some((i) => i.id === s.other.parentUserId)
    expect(["guardian contactable via the unblocked sibling", contactable(withSibling)]).toEqual(["guardian contactable via the unblocked sibling", true])

    // Move the sibling to the class the teacher does NOT teach: no unblocked
    // child remains in the teacher's classes, so the guardian disappears.
    await db.enrollment.updateMany({ where: { studentId: siblingId }, data: { classRoomId: s.otherClassId } })
    await db.student.update({ where: { id: siblingId }, data: { currentClassRoomId: s.otherClassId } })
    const withoutSibling = await call(contactsGET, "/x")
    expect(["guardian contactable only through the blocked child", contactable(withoutSibling)]).toEqual(
      ["guardian contactable only through the blocked child", false]
    )
  })
})

describe("S2d — nothing removes a block by accident", () => {
  it("joining the guardian record to a login (invitation-style) and creating links (enroll-style) keep the block", async () => {
    // Invitation accept joins guardian.userId — the block must survive.
    await db.guardian.update({ where: { id: s.other.guardianId }, data: { userId: s.other.parentUserId } })
    // Enroll-style link creation for another student of the same guardian.
    const another = await db.student.create({
      data: { schoolId: s.schoolId, studentNo: "NO-ZSIB2", fullName: "ZSIBLING2", fullNameAr: "ZSIBLING2", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.classRoomId },
    })
    await db.studentGuardian.create({ data: { studentId: another.id, guardianId: s.other.guardianId, isPrimary: false, custody: "SOLE" } })
    const link = await db.studentGuardian.findUnique({ where: { studentId_guardianId: { studentId: s.other.studentId, guardianId: s.other.guardianId } } })
    expect(["block survives guardian joins and new links", [link?.accessBlocked, link?.custody]]).toEqual(["block survives guardian joins and new links", [true, "NONE"]])
  })
})
