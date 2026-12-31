import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { POST as createPOST, GET as inboxGET } from "@/app/api/v1/concerns/route"
import { GET as mineGET } from "@/app/api/v1/concerns/mine/route"
import { GET as detailGET, PATCH as statePATCH } from "@/app/api/v1/concerns/[id]/route"
import { POST as notePOST } from "@/app/api/v1/concerns/[id]/notes/route"
import { GET as optionsGET } from "@/app/api/v1/concerns/options/route"
import { PUT as settingsPUT } from "@/app/api/v1/settings/route"
import { call } from "./helpers/school"

// K1 (plan v3) — concern reporting:
//  - reports save for every signed-in person, and the two NAMED people (and
//    the principal for the routed reports) are the only readers — not the
//    school administrator, not a teacher, not SUPER_ADMIN through "*"
//  - a report about one of the named people is invisible to that person
//    everywhere: not in the inbox, not by id, not as a count
//  - the officer who is replaced loses access at once
//  - the text never reaches the audit log or the notifications
//  - notes are append-only, closing needs a reason, a student's report is
//    never visible to their parents

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const MARK = "ZZSECRETCONCERNTEXT"

let adminId = "", principalId = "", teacherId = "", accountantId = "", superAdminId = ""
let officerId = "", officer2Id = "", studentUserId = "", parentUserId = ""
let schoolId = "", studentId = "", reportId = "", officerReportId = ""

const reportBody = (over: Record<string, unknown> = {}) => ({
  category: "BULLYING",
  aboutKind: "SELF",
  body: `Something happened at the gate. ${MARK}`,
  ...over,
})

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { id: "school", name: "R", nameAr: "R", code: "R" } })
  schoolId = school.id
  await db.academicYear.create({ data: { id: "y", schoolId, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  await db.gradeLevel.create({ data: { id: "g", schoolId, name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId, academicYearId: "y", gradeLevelId: "g", name: "1A", nameAr: "1A" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  principalId = await signInAs("PRINCIPAL")
  accountantId = await signInAs("ACCOUNTANT")
  teacherId = await signInAs("TEACHER")
  superAdminId = await signInAs("SUPER_ADMIN")

  studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { id: "st1", schoolId, studentNo: "S-0001", fullName: "Concern Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room", userId: studentUserId },
  })
  studentId = student.id
  parentUserId = await signInAs("PARENT")
  await db.guardian.create({ data: { userId: parentUserId, fullName: "Guardian", phone: "+967700000001" } })
  await db.studentGuardian.create({ data: { studentId, guardianId: (await db.guardian.findFirstOrThrow({ where: { userId: parentUserId } })).id, isPrimary: true } })

  officerId = await signInAs("WELFARE_OFFICER")
  officer2Id = await signInAs("WELFARE_OFFICER")
  await db.school.update({
    where: { id: schoolId },
    data: { welfareOfficerUserId: officerId, welfareBackupUserId: officer2Id },
  })

  // One concern from the student, one routed away from the officer.
  const created = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody() })
  expect(created.status).toBe(201)
  reportId = created.data.id
  const aboutOfficer = await call(createPOST, "/api/v1/concerns", {
    method: "POST",
    body: reportBody({ category: "STAFF", aboutOfficer: "OFFICER", body: `The officer shouted at me. ${MARK}` }),
  })
  expect(aboutOfficer.status).toBe(201)
  officerReportId = aboutOfficer.data.id
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("who may read the inbox", () => {
  test("the named officer and the named backup read the inbox", async () => {
    await signInAs("WELFARE_OFFICER", officerId)
    const res = await call(inboxGET, "/api/v1/concerns")
    expect(res.status).toBe(200)
    expect(res.data.reports.length).toBeGreaterThanOrEqual(1)
    // The list shows number, date, kind, state — never the text.
    expect(JSON.stringify(res.data)).not.toContain(MARK)

    await signInAs("WELFARE_OFFICER", officer2Id)
    const backup = await call(inboxGET, "/api/v1/concerns")
    expect(backup.status).toBe(200)
  })

  test("the school administrator, an accountant and a teacher are refused", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(403)
    await signInAs("ACCOUNTANT", accountantId)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(403)
    await signInAs("TEACHER", teacherId)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(403)
  })

  test("SUPER_ADMIN is refused through \"*\"", async () => {
    await signInAs("SUPER_ADMIN", superAdminId)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(403)
  })

  test("the principal sees only the report routed away from a named person", async () => {
    await signInAs("PRINCIPAL", principalId)
    const res = await call(inboxGET, "/api/v1/concerns")
    expect(res.status).toBe(200)
    expect(res.data.reports.length).toBe(1)
    expect(res.data.reports[0].id).toBe(officerReportId)
    // And the officer the report is about sees nothing of it anywhere.
    await signInAs("WELFARE_OFFICER", officerId)
    const officerInbox = await call(inboxGET, "/api/v1/concerns")
    expect(officerInbox.status).toBe(200)
    expect(officerInbox.data.reports.some((r: { id: string }) => r.id === officerReportId)).toBe(false)
    const hidden = await call(detailGET, "/api/v1/concerns/x", { params: { id: officerReportId } })
    expect(hidden.status).toBe(404)
    expect(hidden.text).not.toContain(MARK)
  })

  test("a replaced officer loses access at once", async () => {
    // A third welfare officer takes over, so the old officer is fully out.
    const officer3Id = await signInAs("WELFARE_OFFICER")
    await signInAs("SCHOOL_ADMIN", adminId)
    const rename = await call(settingsPUT, "/api/v1/settings", {
      method: "PUT",
      body: { welfareOfficerUserId: officer3Id, welfareBackupUserId: officer2Id },
    })
    expect(rename.status).toBe(200)
    await signInAs("WELFARE_OFFICER", officerId)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(403)
    // The new officer reads at once.
    await signInAs("WELFARE_OFFICER", officer3Id)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(200)
    // Put the original naming back for the later tests.
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(settingsPUT, "/api/v1/settings", { method: "PUT", body: { welfareOfficerUserId: officerId, welfareBackupUserId: officer2Id } })
    await signInAs("WELFARE_OFFICER", officerId)
    expect((await call(inboxGET, "/api/v1/concerns")).status).toBe(200)
  })

  test("the naming rules: both must hold WELFARE_OFFICER on an open account, and they cannot be the same person", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const same = await call(settingsPUT, "/api/v1/settings", { method: "PUT", body: { welfareOfficerUserId: officerId, welfareBackupUserId: officerId } })
    expect(same.status).toBe(422)
    const stranger = await call(settingsPUT, "/api/v1/settings", { method: "PUT", body: { welfareOfficerUserId: "no-such-user" } })
    expect(stranger.status).toBe(422)
    const parentAsOfficer = await call(settingsPUT, "/api/v1/settings", { method: "PUT", body: { welfareOfficerUserId: parentUserId } })
    expect(parentAsOfficer.status).toBe(422)
  })
})

describe("filing and handling a report", () => {
  test("a student files a concern and gets a reference number", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ category: "ONLINE" }) })
    expect(res.status).toBe(201)
    expect(res.data.referenceNo).toBeGreaterThan(0)
    expect(res.data.next).toBeTruthy()
    // My reports shows number, date, state — never the text.
    const mine = await call(mineGET, "/api/v1/concerns/mine")
    expect(mine.status).toBe(200)
    expect(mine.data.reports.length).toBeGreaterThanOrEqual(1)
    expect(JSON.stringify(mine.data)).not.toContain(MARK)
  })

  test("a parent files about their child; another family's child is refused", async () => {
    await signInAs("PARENT", parentUserId)
    const ok = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ aboutKind: "CHILD", studentId }) })
    expect(ok.status).toBe(201)
    const stranger = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ aboutKind: "CHILD", studentId: "not-my-child" }) })
    expect(stranger.status).toBe(422)
  })

  test("a child's report is never visible to the parents", async () => {
    // The student's report from the first test — the parent's "mine" has no
    // trace of it and no count of it.
    await signInAs("PARENT", parentUserId)
    const mine = await call(mineGET, "/api/v1/concerns/mine")
    expect(mine.status).toBe(200)
    expect(JSON.stringify(mine.data)).not.toContain(studentId)
    const inbox = await call(inboxGET, "/api/v1/concerns")
    expect(inbox.status).toBe(403)
  })

  test("notes are append-only and closing needs a reason", async () => {
    await signInAs("WELFARE_OFFICER", officerId)
    const note = await call(notePOST, "/api/v1/concerns/x/notes", { method: "POST", body: { body: "Called the guardian today." }, params: { id: reportId } })
    expect(note.status).toBe(201)
    const detail = await call(detailGET, "/api/v1/concerns/x", { params: { id: reportId } })
    expect(detail.status).toBe(200)
    expect(detail.data.body).toContain(MARK)
    expect(detail.data.notes).toHaveLength(1)
    expect(detail.data.firstOpenedAt).toBeTruthy()

    const noReason = await call(statePATCH, "/api/v1/concerns/x", { method: "PATCH", body: { state: "CLOSED" }, params: { id: reportId } })
    expect(noReason.status).toBe(422)
    const close = await call(statePATCH, "/api/v1/concerns/x", { method: "PATCH", body: { state: "CLOSED", closeReason: "Handled with the family and the class teacher." }, params: { id: reportId } })
    expect(close.status).toBe(200)
    const reopened = await call(detailGET, "/api/v1/concerns/x", { params: { id: reportId } })
    expect(reopened.data.state).toBe("CLOSED")
    expect(reopened.data.closeReason).toBeTruthy()
  })

  test("a parent and a teacher cannot open a report by id", async () => {
    await signInAs("PARENT", parentUserId)
    expect((await call(detailGET, "/api/v1/concerns/x", { params: { id: reportId } })).status).toBe(404)
    await signInAs("TEACHER", teacherId)
    expect((await call(detailGET, "/api/v1/concerns/x", { params: { id: reportId } })).status).toBe(404)
    expect((await call(notePOST, "/api/v1/concerns/x/notes", { method: "POST", body: { body: "no" }, params: { id: reportId } })).status).toBe(404)
    expect((await call(statePATCH, "/api/v1/concerns/x", { method: "PATCH", body: { state: "IN_REVIEW" }, params: { id: reportId } })).status).toBe(404)
  })

  test("at most 10 reports an hour per person", async () => {
    await signInAs("STUDENT", studentUserId)
    let last = 0
    for (let i = 0; i < 12; i++) {
      const res = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ category: "OTHER", aboutKind: "OTHER", aboutText: "A neighbour", body: `Filling the hourly window, try ${i}.` }) })
      last = res.status
      if (res.status === 429) {
        expect(res.error?.message.length).toBeGreaterThan(0)
        break
      }
    }
    expect(last).toBe(429)
  })
})

describe("nobody named", () => {
  test("reports still save and the principal reads them", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(settingsPUT, "/api/v1/settings", { method: "PUT", body: { welfareOfficerUserId: "", welfareBackupUserId: "" } })

    // A fresh student — the rate limit is per person, and the earlier tests
    // filled this student's window.
    const fresh = await signInAs("STUDENT")
    const created = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ category: "HEALTH_HOME" }) })
    expect(created.status).toBe(201)

    await signInAs("PRINCIPAL", principalId)
    const inbox = await call(inboxGET, "/api/v1/concerns")
    expect(inbox.status).toBe(200)
    expect(inbox.data.reports.length).toBeGreaterThanOrEqual(1)

    // A named-free school: the options endpoint says nobody is named, so the
    // form hides the officer questions.
    await signInAs("STUDENT", fresh)
    const options = await call(optionsGET, "/api/v1/concerns/options")
    expect(options.status).toBe(200)
    expect(options.data.officerNamed).toBe(false)

    // Back to named for the audit tests.
    await signInAs("SCHOOL_ADMIN", adminId)
    await call(settingsPUT, "/api/v1/settings", { method: "PUT", body: { welfareOfficerUserId: officerId, welfareBackupUserId: officer2Id } })
  })
})

describe("the text never leaks into the audit log or the notifications", () => {
  test("audit rows and notifications hold no words from any concern", async () => {
    const audits = await db.auditLog.findMany({ where: { entity: { in: ["ConcernReport", "ConcernNote"] } } })
    expect(audits.length).toBeGreaterThan(0)
    for (const row of audits) {
      expect(JSON.stringify(row.meta ?? "")).not.toContain(MARK)
    }
    const notifications = await db.notification.findMany({ where: { link: "/admin/concerns" } })
    expect(notifications.length).toBeGreaterThan(0)
    for (const n of notifications) {
      expect(`${n.title} ${n.body} ${n.titleAr ?? ""} ${n.bodyAr ?? ""}`).not.toContain(MARK)
      // And the notice says nothing about a name or a kind.
      expect(n.body).toBe("Open the concerns inbox to read it.")
    }
    // The naming notices exist too.
    const naming = await db.notification.findMany({ where: { link: "/admin/settings" } })
    expect(naming.length).toBeGreaterThan(0)
  })

  test("opening a report is recorded on the report and in the audit log", async () => {
    await signInAs("WELFARE_OFFICER", officerId)
    await call(detailGET, "/api/v1/concerns/x", { params: { id: reportId } })
    const opens = await db.auditLog.findMany({ where: { action: "CONCERN_REPORT_OPEN", entityId: reportId } })
    expect(opens.length).toBeGreaterThan(0)
    const report = await db.concernReport.findUniqueOrThrow({ where: { id: reportId }, select: { firstOpenedAt: true, firstOpenedById: true } })
    expect(report.firstOpenedAt).toBeTruthy()
    expect(report.firstOpenedById).toBe(officerId)
  })
})

describe("deleting a student keeps the report", () => {
  test("a hard delete keeps the report and empties the student link", async () => {
    // The app's own withdrawal is soft; when a school removes a student for
    // good, the schema's ON DELETE SET NULL must keep the record.
    const extraUser = await signInAs("STUDENT")
    const extra = await db.student.create({
      data: { id: "st-del", schoolId, studentNo: "S-DEL", fullName: "Leaver Kid", gender: "FEMALE", dateOfBirth: DAY, userId: extraUser },
    })
    const row = await db.concernReport.create({
      data: { schoolId, referenceNo: 900, reporterUserId: extraUser, reporterRole: "STUDENT", aboutKind: "SELF", studentId: extra.id, category: "OTHER", body: "Report about a student who will be deleted." },
    })
    await db.student.delete({ where: { id: extra.id } })
    const kept = await db.concernReport.findUniqueOrThrow({ where: { id: row.id } })
    expect(kept.studentId).toBeNull()
  })
})
