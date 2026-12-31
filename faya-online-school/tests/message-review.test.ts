import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call, createSchool, OTHER } from "./helpers/school"
import { POST as reviewPOST, GET as looksGET } from "@/app/api/v1/messages/review/route"
import { GET as targetsGET } from "@/app/api/v1/messages/review/targets/route"
import { POST as createPOST } from "@/app/api/v1/concerns/route"
import { GET as detailGET } from "@/app/api/v1/concerns/[id]/route"
import { POST as messagesPOST } from "@/app/api/v1/messages/route"

// K3 (plan v3) — message review:
//  - exactly SCHOOL_ADMIN and PRINCIPAL accounts review; a SUPER_ADMIN
//    without one of those roles is refused even though its catalog role
//    carries "*"; a teacher and an accountant are refused
//  - no reason (or a short one) answers 422; every look is stored with who,
//    whose, the period, the reason and when — and cannot be changed or
//    deleted
//  - read only: reviewing never touches readAt, and a reviewer cannot open
//    their own conversations through this screen
//  - POST messages stops writing the subject into the audit log
//  - "report this message": only the recipient reports, the officer sees the
//    one message's text and sender, and nobody tells the sender

jest.setTimeout(120_000)

const MARK = "ZZSECRETMESSAGEBODY"

let adminId = "", principalId = "", superAdminId = "", teacherId = "", classRoomId = ""
let studentUserId = "", messageId = "", otherParentUserId = ""
let periodFrom: Date, periodTo: Date

beforeAll(async () => {
  createTestDatabase()
  const s = await createSchool()
  classRoomId = s.classRoomId
  studentUserId = s.own.studentUserId
  otherParentUserId = s.other.parentUserId

  adminId = await signInAs("SCHOOL_ADMIN")
  principalId = await signInAs("PRINCIPAL")
  superAdminId = await signInAs("SUPER_ADMIN")
  teacherId = await signInAs("TEACHER")

  // A message from the class teacher to the student, with the family's word.
  await signInAs("TEACHER", s.teacherA.userId)
  const sent = await call(messagesPOST, "/api/v1/messages", {
    method: "POST",
    body: { recipientId: s.own.studentUserId, subject: "Question about homework", body: `Something private. ${MARK}` },
  })
  expect(sent.status).toBe(201)
  messageId = sent.data.id
  const row = await db.message.findUniqueOrThrow({ where: { id: messageId }, select: { createdAt: true } })
  periodFrom = new Date(row.createdAt.getTime() - 60_000)
  periodTo = new Date(row.createdAt.getTime() + 60_000)
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("who may review", () => {
  test("the school administrator and the principal review with a reason", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "A safeguarding question about this student." },
    })
    expect(res.status).toBe(200)
    expect(res.data.conversations.length).toBe(1)
    expect(res.data.conversations[0].body).toContain(MARK)
    expect(res.data.conversations[0].readAt).toBeNull()

    await signInAs("PRINCIPAL", principalId)
    const again = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "Checking the same thread again." },
    })
    expect(again.status).toBe(200)
    expect(again.data.conversations.length).toBe(1)
  })

  test("SUPER_ADMIN without SCHOOL_ADMIN or PRINCIPAL is refused", async () => {
    await signInAs("SUPER_ADMIN", superAdminId)
    const res = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "The platform owner asks to look." },
    })
    expect(res.status).toBe(403)
    expect((await call(looksGET, "/api/v1/messages/review")).status).toBe(403)
  })

  test("a teacher and an accountant are refused", async () => {
    await signInAs("TEACHER", teacherId)
    expect((await call(looksGET, "/api/v1/messages/review")).status).toBe(403)
    const res = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "A teacher asks to look." },
    })
    expect(res.status).toBe(403)
    await signInAs("ACCOUNTANT")
    expect((await call(looksGET, "/api/v1/messages/review")).status).toBe(403)
  })

  test("a reviewer cannot review their own conversations here", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: adminId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "Trying to read my own inbox through the review." },
    })
    expect(res.status).toBe(403)
  })

  test("an unauthenticated caller is refused", async () => {
    signOut()
    expect((await call(looksGET, "/api/v1/messages/review")).status).toBe(401)
    await signInAs("SCHOOL_ADMIN", adminId)
  })
})

describe("the rules of a look", () => {
  test("without a reason, or with a short one, the server answers 422", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const none = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "" },
    })
    expect(none.status).toBe(422)
    const short = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "just why" },
    })
    expect(short.status).toBe(422)
  })

  test("every look is stored with who, whose, period, reason and when", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const looks = await call(looksGET, "/api/v1/messages/review")
    expect(looks.status).toBe(200)
    expect(looks.data.looks.length).toBeGreaterThanOrEqual(1)
    const first = looks.data.looks[0]
    expect(first.reviewerName).toBeTruthy()
    expect(first.reason.length).toBeGreaterThanOrEqual(10)
    expect(first.createdAt).toBeTruthy()
  })

  test("reviewing never touches readAt", async () => {
    const before = await db.message.findUniqueOrThrow({ where: { id: messageId }, select: { readAt: true } })
    await signInAs("PRINCIPAL", principalId)
    await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "Reading again must not mark anything as read." },
    })
    const after = await db.message.findUniqueOrThrow({ where: { id: messageId }, select: { readAt: true } })
    expect(after.readAt).toEqual(before.readAt)
    expect(after.readAt).toBeNull()
  })

  test("the look cannot be changed or deleted — no such route exists", async () => {
    // The review module exposes only POST (a look) and GET (the list).
    const mod = (await import("@/app/api/v1/messages/review/route")) as Record<string, unknown>
    expect(mod.PATCH).toBeUndefined()
    expect(mod.DELETE).toBeUndefined()
    expect(mod.PUT).toBeUndefined()
  })

  test("the person search answers to reviewers only, with names and roles", async () => {
    await signInAs("TEACHER", teacherId)
    expect((await call(targetsGET, "/api/v1/messages/review/targets?search=Kid")).status).toBe(403)
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(targetsGET, "/api/v1/messages/review/targets?search=TEACHER")
    expect(res.status).toBe(200)
    expect(res.data.targets.length).toBeGreaterThanOrEqual(1)
    expect(JSON.stringify(res.data)).not.toContain("@")
  })
})

describe("the audit log and reporting a message", () => {
  test("POST messages no longer writes the subject into the audit log", async () => {
    const rows = await db.auditLog.findMany({ where: { entity: "Message", entityId: messageId } })
    expect(rows.length).toBe(1)
    expect(JSON.stringify(rows[0].meta ?? "")).not.toContain("homework")
    expect(JSON.stringify(rows[0].meta ?? "")).not.toContain(MARK)
  })

  test("only the recipient reports a message; the officer sees its text and sender", async () => {
    // The student received the message: they report it.
    await signInAs("STUDENT", studentUserId)
    const created = await call(createPOST, "/api/v1/concerns", {
      method: "POST",
      body: { category: "ONLINE", aboutKind: "SELF", messageId, body: `This message worries me, please look at it. ${MARK}` },
    })
    expect(created.status).toBe(201)
    // The sender (the teacher) cannot report the same message.
    await signInAs("TEACHER", teacherId)
    const senderRefused = await call(createPOST, "/api/v1/concerns", {
      method: "POST",
      body: { category: "ONLINE", aboutKind: "SELF", messageId, body: "Trying to report my own message." },
    })
    expect(senderRefused.status).toBe(422)

    // The officer sees the one message's text and sender. Name the officer
    // first: only the two named people read concerns.
    const officer = await signInAs("WELFARE_OFFICER")
    const backup = await signInAs("WELFARE_OFFICER")
    await db.school.updateMany({ data: { welfareOfficerUserId: officer, welfareBackupUserId: backup } })
    await signInAs("WELFARE_OFFICER", officer)
    const detail = await call(detailGET, "/api/v1/concerns/x", { params: { id: created.data.id } })
    expect(detail.status).toBe(200)
    expect(detail.data.reportedMessage.body).toContain(MARK)
    expect(detail.data.reportedMessage.senderName).toBeTruthy()
    // Nothing told the sender: no notification about the concern carries the
    // message or its words.
    const notif = await db.notification.findMany({ where: { link: "/admin/concerns" } })
    for (const n of notif) {
      expect(`${n.title} ${n.body} ${n.titleAr ?? ""} ${n.bodyAr ?? ""}`).not.toContain(MARK)
    }
  })

  test("the family-privacy word never crosses between families through review", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "CLASS", targetId: classRoomId, from: periodFrom.toISOString(), to: periodTo.toISOString(), reason: "A class-wide check with a recorded reason." },
    })
    expect(res.status).toBe(200)
    expect(JSON.stringify(res.data)).not.toContain(OTHER)
  })
})

describe("L2 review findings", () => {
  test("a reviewer's own messages are left out of a look and counted (L2.1)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    // The reviewer writes to the student, then looks at the student's
    // conversation: their own message must not appear, and the answer says
    // how many were left out.
    const own = await call(messagesPOST, "/api/v1/messages", {
      method: "POST",
      body: { recipientId: studentUserId, subject: "From the office", body: "Please bring your file tomorrow." },
    })
    expect(own.status).toBe(201)

    const msgs = await db.message.findMany({
      where: { OR: [{ senderId: studentUserId }, { recipientId: studentUserId }] },
      select: { createdAt: true },
    })
    const from = new Date(Math.min(...msgs.map((m) => m.createdAt.getTime())) - 60_000)
    const to = new Date(Math.max(...msgs.map((m) => m.createdAt.getTime())) + 60_000)
    const res = await call(reviewPOST, "/api/v1/messages/review", {
      method: "POST",
      body: { targetKind: "PERSON", targetId: studentUserId, from: from.toISOString(), to: to.toISOString(), reason: "Checking that the reviewer's own words stay private." },
    })
    expect(res.status).toBe(200)
    // Only the class teacher's message is listed.
    expect(res.data.conversations).toHaveLength(1)
    expect(res.data.conversations[0].body).toContain(MARK)
    expect(JSON.stringify(res.data.conversations)).not.toContain("From the office")
    expect(res.data.excludedOwn).toBe(1)
  })

  test("the search finds a closed account, ignores case and reads Arabic names (L2.2)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    // The other family's parent: an Arabic name and a CLOSED account.
    await db.user.update({ where: { id: otherParentUserId }, data: { fullNameAr: "ولي أمر تجريبي", isActive: false } })
    const byCase = await call(targetsGET, "/api/v1/messages/review/targets?search=PARENT")
    expect(byCase.status).toBe(200)
    const closed = byCase.data.targets.find((p: { id: string }) => p.id === otherParentUserId)
    expect(closed).toBeTruthy()
    expect(closed.closed).toBe(true)
    const byArabic = await call(targetsGET, `/api/v1/messages/review/targets?search=${encodeURIComponent("ولي أمر")}`)
    expect(byArabic.status).toBe(200)
    expect(byArabic.data.targets.some((p: { id: string }) => p.id === otherParentUserId)).toBe(true)
  })
})
