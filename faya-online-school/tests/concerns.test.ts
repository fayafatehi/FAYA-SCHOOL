import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { POST as createPOST, GET as inboxGET } from "@/app/api/v1/concerns/route"
import { GET as mineGET } from "@/app/api/v1/concerns/mine/route"
import { GET as detailGET, PATCH as statePATCH } from "@/app/api/v1/concerns/[id]/route"
import { POST as notePOST } from "@/app/api/v1/concerns/[id]/notes/route"
import { GET as optionsGET } from "@/app/api/v1/concerns/options/route"
import { PUT as settingsPUT } from "@/app/api/v1/settings/route"
import AdminHome from "@/app/admin/page"
import AuditPage from "@/app/admin/audit/page"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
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

describe("nobody else learns that a report exists", () => {
  const textOf = (node: unknown, seen = new Set<unknown>()): string => {
    if (node === null || typeof node !== "object") return `${String(node)}\n`
    if (seen.has(node)) return ""
    seen.add(node)
    return Object.entries(node).filter(([key]) => !key.startsWith("_")).map(([, value]) => textOf(value, seen)).join("")
  }

  test("the start page and the log page show no row about a report, not even an old one", async () => {
    const kid = await db.user.update({ where: { id: studentUserId }, data: { fullName: "Afraid Kid" } })
    // Rows written before the kind was left out of the log still hold it.
    await db.auditLog.create({ data: { userId: kid.id, action: "CONCERN_REPORT_CREATE", entity: "ConcernReport", entityId: reportId, meta: JSON.stringify({ category: "HURT_OR_AFRAID" }) } })
    await db.auditLog.create({ data: { userId: officerId, action: "CONCERN_NOTE_CREATE", entity: "ConcernNote", entityId: "n", meta: JSON.stringify({ reportId }) } })
    const other = await db.auditLog.create({ data: { userId: accountantId, action: "PAYMENT_RECORD", entity: "Payment", entityId: "p" } })

    const seen: string[] = []
    for (const [role, id] of [["TEACHER", teacherId], ["ACCOUNTANT", accountantId], ["SCHOOL_ADMIN", adminId], ["PRINCIPAL", principalId], ["SUPER_ADMIN", superAdminId], ["WELFARE_OFFICER", officerId]]) {
      await signInAs(role, id)
      const home = textOf(await AdminHome())
      if (/CONCERN|Concern(Report|Note)|HURT_OR_AFRAID|Afraid Kid/.test(home)) seen.push(`${role}: start page`)
      expect([role, "other actions still show", home.includes(other.action)]).toEqual([role, "other actions still show", true])
    }
    for (const [role, id] of [["SCHOOL_ADMIN", adminId], ["PRINCIPAL", principalId], ["SUPER_ADMIN", superAdminId]]) {
      await signInAs(role, id)
      const log = textOf(await AuditPage())
      if (/CONCERN|Concern(Report|Note)|HURT_OR_AFRAID|Afraid Kid/.test(log)) seen.push(`${role}: log page`)
      expect([role, "other actions still show", log.includes(other.action)]).toEqual([role, "other actions still show", true])
    }
    expect(seen).toEqual([])
  })

  test("every query that lists the log leaves the reports out", () => {
    const src = path.join(__dirname, "../src")
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
    const lists = files.flatMap((f) =>
      readFileSync(path.join(src, f), "utf8").split(/(?=auditLog\.(?:findMany|findFirst|groupBy)\()/).slice(1).map((call) => ({ f, ok: /^[^]{0,200}?GENERAL_LOG/.test(call) })))
    expect(lists.length).toBeGreaterThanOrEqual(2)
    expect(lists.filter((l) => !l.ok).map((l) => l.f)).toEqual([])
  })

  test("a new row holds the id of the report and not the kind", async () => {
    const other = await signInAs("ACCOUNTANT")
    const res = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ category: "HURT_OR_AFRAID" }) })
    expect(res.status).toBe(201)
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "CONCERN_REPORT_CREATE", entityId: res.data.id } })
    expect([row.userId, row.meta]).toEqual([other, null])
  })
})

describe("the officer knows who the report is about", () => {
  const open = async (id: string) => (await call(detailGET, "/api/v1/concerns/x", { params: { id } })).data

  test("a child about themselves: name, class and number", async () => {
    // Written straight to the database: this child has used up the hour's reports.
    const report = await db.concernReport.create({
      data: { schoolId, referenceNo: 800, reporterUserId: studentUserId, reporterRole: "STUDENT", aboutKind: "SELF", studentId, category: "HURT_OR_AFRAID", body: "I am afraid to go home." },
    })
    await signInAs("WELFARE_OFFICER", officerId)
    const data = await open(report.id)
    expect(data.student).toEqual({ fullName: "Concern Kid", fullNameAr: null, studentNo: "S-0001", className: "1A", classNameAr: "1A" })
    expect([data.reporter.fullName, data.reporterRole]).toEqual(["Afraid Kid", "STUDENT"])
  })

  test("a parent about their child: the child and the parent", async () => {
    await signInAs("PARENT", parentUserId)
    await db.user.update({ where: { id: parentUserId }, data: { fullName: "Worried Parent" } })
    const res = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ aboutKind: "CHILD", studentId }) })
    expect(res.status).toBe(201)
    await signInAs("WELFARE_OFFICER", officer2Id)
    const data = await open(res.data.id)
    expect([data.student.fullName, data.reporter.fullName, data.reporterRole]).toEqual(["Concern Kid", "Worried Parent", "PARENT"])
  })

  test("the names are in the opened report only: not in the list, not for the person it is about", async () => {
    await signInAs("WELFARE_OFFICER", officerId)
    const list = JSON.stringify((await call(inboxGET, "/api/v1/concerns")).data)
    for (const name of ["Concern Kid", "Afraid Kid", "Worried Parent"]) expect([name, list.includes(name)]).toEqual([name, false])
    const own = await call(detailGET, "/api/v1/concerns/x", { params: { id: officerReportId } })
    expect(own.status).toBe(404)
    expect(JSON.stringify(own)).not.toContain("Concern Kid")
    await signInAs("SCHOOL_ADMIN", adminId)
    expect((await call(detailGET, "/api/v1/concerns/x", { params: { id: reportId } })).status).toBe(404)
  })
})

describe("L1 review findings", () => {
  test("an officer who also holds PRINCIPAL never reads a report about themselves (L1.1)", async () => {
    // Make the officer the principal too, then file a report about them (as
    // a fresh student, so the rate limit does not interfere).
    await db.userRole.create({
      data: { userId: officerId, roleId: (await db.role.findUniqueOrThrow({ where: { key: "PRINCIPAL" } })).id },
    }).catch(() => undefined)
    const filer = await signInAs("STUDENT")
    const created = await call(createPOST, "/api/v1/concerns", {
      method: "POST",
      body: { category: "STAFF", aboutKind: "SELF", aboutOfficer: "OFFICER", body: "A report about the officer who is also the principal." },
    })
    expect(created.status).toBe(201)
    await signInAs("WELFARE_OFFICER", officerId)
    // Not by id:
    const detail = await call(detailGET, "/api/v1/concerns/x", { params: { id: created.data.id } })
    expect(detail.status).toBe(404)
    // Not in the list (they see other reports, never this one):
    const inbox = await call(inboxGET, "/api/v1/concerns")
    expect(inbox.data.reports.some((r: { id: string }) => r.id === created.data.id)).toBe(false)
    // Cleanup the extra role link.
    await db.userRole.deleteMany({ where: { userId: officerId, role: { key: "PRINCIPAL" } } })
  })

  test("report numbers are random six-digit numbers (L1.2)", async () => {
    const fresh = await signInAs("STUDENT")
    const res = await call(createPOST, "/api/v1/concerns", { method: "POST", body: reportBody({ category: "OTHER" }) })
    expect(res.status).toBe(201)
    expect(res.data.referenceNo).toBeGreaterThanOrEqual(100000)
    expect(res.data.referenceNo).toBeLessThanOrEqual(999999)
  })

  test("a teacher who is also a parent may report about a pupil of their class (L1.3)", async () => {
    // Give the teacher account a guardian profile linked to a pupil of the
    // class they teach, and the PARENT role. Either rule must allow it.
    await db.student.create({
      data: { id: "st-tp", schoolId: "school", studentNo: "S-TP", fullName: "Teacher Parent Kid", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "room" },
    })
    const guardian = await db.guardian.create({ data: { userId: teacherId, fullName: "Teacher Parent", phone: "+967700000008" } })
    await db.studentGuardian.create({ data: { studentId: "st-tp", guardianId: guardian.id, isPrimary: true } })
    await db.enrollment.create({ data: { studentId: "st-tp", classRoomId: "room", academicYearId: "y", status: "ACTIVE" } })
    await db.userRole.create({
      data: { userId: teacherId, roleId: (await db.role.findUniqueOrThrow({ where: { key: "PARENT" } })).id },
    }).catch(() => undefined)
    await signInAs("TEACHER", teacherId)
    const res = await call(createPOST, "/api/v1/concerns", {
      method: "POST",
      body: { category: "BULLYING", aboutKind: "CHILD", studentId: "st-tp", body: "My own child and my own pupil — either rule allows this." },
    })
    expect(res.status).toBe(201)
    await db.userRole.deleteMany({ where: { userId: teacherId, role: { key: "PARENT" } } })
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
