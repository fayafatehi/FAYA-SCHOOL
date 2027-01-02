import http from "node:http"
import type { AddressInfo } from "node:net"

import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)
jest.mock("@/lib/push", () => ({ vapidConfigured: () => false, sendPushToUser: async () => undefined }))

import { db } from "@/lib/prisma"
import { call, createSchool } from "./helpers/school"
import { SIG_PNG } from "./helpers/signature-fixtures"
import { inFlightSends, todayInTimezone } from "@/lib/absence-notices"
import { buildPaperConsentBody } from "@/lib/paper-consent"
import { buildSignBody, isFinalRefusal } from "@/lib/driver-sign"
import { matchesBlockedGuardian, mayAllowByPhone, PHONE_ROLES } from "@/lib/pickup-block"
import { consentTextFor } from "@/lib/consents"
import { POST as listPOST } from "@/app/api/v1/attendance/sessions/route"
import { PATCH as recordPATCH } from "@/app/api/v1/attendance/records/[id]/route"
import { GET as countsGET, POST as retryPOST } from "@/app/api/v1/attendance/absence-notices/route"
import { PUT as settingsPUT } from "@/app/api/v1/settings/route"
import { POST as paperPOST } from "@/app/api/v1/consents/paper/route"
import { GET as studentConsentsGET } from "@/app/api/v1/consents/[studentId]/route"
import { POST as previewPOST } from "@/app/api/v1/notify/broadcast/preview/route"
import { POST as broadcastPOST } from "@/app/api/v1/notify/broadcast/route"
import { POST as testSendPOST } from "@/app/api/v1/integrations/test-send/route"
import { POST as driverKeyPOST } from "@/app/api/v1/transport/vehicles/[id]/driver-key/route"
import { POST as manifestPOST } from "@/app/api/v1/transport/device/manifest/route"
import { POST as signPOST } from "@/app/api/v1/transport/sign/route"
import { GET as signaturesGET } from "@/app/api/v1/transport/signatures/route"
import { GET as pickupGET } from "@/app/api/v1/transport/students/[id]/pickup-people/route"
import { GET as coachGET } from "@/app/api/v1/assistant/study-coach/route"
import { GET as linesGET } from "@/app/api/v1/assistant/pronunciation/lines/route"

// The points left open by the review of L1 to L4. Each test fails without its
// repair. The WhatsApp company is a small server here that keeps what it gets.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const today = () => todayInTimezone(new Date(), "Asia/Aden")

let company: http.Server
let sent: string[] = []
let adminId = "", schoolId = "", classRoomId = "", otherClassId = "", yearId = "", teacherUserId = ""
let n = 0

beforeAll(async () => {
  createTestDatabase()
  const s = await createSchool()
  ;({ schoolId, classRoomId, otherClassId, yearId } = s)
  teacherUserId = s.teacherA.userId
  adminId = await signInAs("SCHOOL_ADMIN")
  company = http.createServer((req, res) => {
    let body = ""
    req.on("data", (c) => (body += c))
    req.on("end", () => {
      sent.push(body)
      res.setHeader("content-type", "application/json").end("{}")
    })
  })
  await new Promise<void>((r) => company.listen(0, "127.0.0.1", r))
  const url = `http://127.0.0.1:${(company.address() as AddressInfo).port}/wa`
  await db.setting.create({ data: { key: "integrations.channels", value: JSON.stringify({ WHATSAPP: { provider: "http", url } }) } })
  await db.setting.create({ data: { key: "absence.whatsapp", value: "1" } })
})

afterAll(async () => {
  await new Promise((r) => company.close(r))
  await db.$disconnect()
  removeTestDatabase()
})

/** A child of the class with one guardian, who may have no account and may have agreed to WhatsApp on paper. */
async function child(opts: { account?: boolean; whatsapp?: boolean; room?: string } = {}) {
  n += 1
  const userId = opts.account === false ? null : await signInAs("PARENT")
  const student = await db.student.create({ data: { schoolId, studentNo: `NO-F${n}`, fullName: `Fix Kid ${n}`, fullNameAr: `طفل ${n}`, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: opts.room ?? classRoomId } })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: opts.room ?? classRoomId, academicYearId: yearId } })
  const guardian = await db.guardian.create({ data: { userId, fullName: `Fix Guardian ${n}`, phone: `+96777100${String(n).padStart(4, "0")}` } })
  const link = await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })
  await signInAs("SCHOOL_ADMIN", adminId)
  if (opts.whatsapp) {
    const res = await call(paperPOST, "/api/v1/consents/paper", { method: "POST", body: buildPaperConsentBody({ studentId: student.id, kind: "WHATSAPP", value: "YES", guardianId: guardian.id }) })
    expect(res.status).toBe(201)
  }
  return { id: student.id, guardianId: guardian.id, guardian, linkId: link.id, parentUserId: userId }
}

async function settle() {
  while (inFlightSends.size > 0) {
    await Promise.all([...inFlightSends])
    await new Promise((r) => setTimeout(r, 5))
  }
}

async function mark(studentId: string, status: string, room = classRoomId) {
  const res = await call(listPOST, "/api/v1/attendance/sessions", { method: "POST", body: { classRoomId: room, date: today(), records: [{ studentId, status }] } })
  expect(res.status).toBe(200)
  await settle()
  // U2: the WhatsApp messages go through the outbox — the small company
  // server above sees them only when the sender runs (forced in tests).
  const { kickOutbox } = await import("@/lib/outbox")
  await kickOutbox({ force: true })
}

const rowsOf = async (studentId: string) =>
  (await db.absenceNotice.findMany({ where: { studentId }, orderBy: [{ kind: "asc" }, { channel: "asc" }] })).map((r) => `${r.kind} ${r.channel} ${r.status}`)

describe("the last message a family reads is true", () => {
  test("a guardian who was told by WhatsApp only gets the correction by WhatsApp", async () => {
    const c = await child({ account: false, whatsapp: true })
    sent = []
    await mark(c.id, "ABSENT")
    expect(sent).toHaveLength(1)
    await mark(c.id, "LATE")
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain("متأخرًا")
    expect(await rowsOf(c.id)).toEqual(["CORRECTION WHATSAPP SENT", "NOTICE WHATSAPP SENT"])
  })

  test("a guardian who was told on both channels is corrected on both", async () => {
    const c = await child({ whatsapp: true })
    sent = []
    await mark(c.id, "ABSENT")
    await mark(c.id, "PRESENT")
    expect(sent).toHaveLength(2)
    expect(await rowsOf(c.id)).toEqual(["CORRECTION IN_APP SENT", "CORRECTION WHATSAPP SENT", "NOTICE IN_APP SENT", "NOTICE WHATSAPP SENT"])
  })

  test("absent, late, absent, present: four messages, and each says what is stored", async () => {
    const c = await child()
    const last = async () => (await db.notification.findMany({ where: { userId: c.parentUserId as string }, orderBy: { createdAt: "asc" } })).map((x) => x.body)
    await mark(c.id, "ABSENT")
    await mark(c.id, "ABSENT") // saved twice: told once
    expect(await last()).toHaveLength(1)
    await mark(c.id, "LATE")
    await mark(c.id, "ABSENT")
    let bodies = await last()
    expect(bodies).toHaveLength(3)
    expect(bodies[2]).toBe(bodies[0])
    await mark(c.id, "PRESENT")
    await mark(c.id, "PRESENT")
    bodies = await last()
    expect(bodies).toHaveLength(4)
    expect(bodies[3]).toContain("present")
  })

  test("a message that never went out is called off, and Try again does not send it", async () => {
    const c = await child()
    await mark(c.id, "ABSENT")
    await db.absenceNotice.updateMany({ where: { studentId: c.id }, data: { status: "FAILED" } })
    const before = await db.notification.count({ where: { userId: c.parentUserId as string } })
    await mark(c.id, "PRESENT")
    expect(await rowsOf(c.id)).toEqual(["NOTICE IN_APP CANCELLED"])
    const res = await call(retryPOST, "/api/v1/attendance/absence-notices", { method: "POST", body: { date: today() } })
    expect(res.status).toBe(200)
    expect(await db.notification.count({ where: { userId: c.parentUserId as string } })).toBe(before)
    // Absent again: now the message goes out.
    await mark(c.id, "ABSENT")
    expect(await rowsOf(c.id)).toEqual(["NOTICE IN_APP SENT"])
  })

  test("the message carries the same day as the attendance, whatever the database server's time zone", async () => {
    const c = await child()
    await mark(c.id, "ABSENT")
    const notice = await db.absenceNotice.findFirstOrThrow({ where: { studentId: c.id } })
    const record = await db.attendanceRecord.findFirstOrThrow({ where: { studentId: c.id }, include: { session: true } })
    expect(notice.date.getTime()).toBe(record.session.date.getTime())
    expect(Math.abs(Date.now() - notice.createdAt.getTime())).toBeLessThan(60_000)
  })

  test("two people save a class for the first time at the same moment: one list, both answers 200", async () => {
    const a = await child({ room: otherClassId })
    const save = (status: string) => call(listPOST, "/api/v1/attendance/sessions", { method: "POST", body: { classRoomId: otherClassId, date: today(), records: [{ studentId: a.id, status }] } })
    const res = await Promise.all([save("ABSENT"), save("ABSENT"), save("ABSENT")])
    await settle()
    expect(res.map((r) => r.status)).toEqual([200, 200, 200])
    expect(await db.attendanceSession.count({ where: { classRoomId: otherClassId, date: new Date(`${today()}T00:00:00`) } })).toBe(1)
    expect(await db.notification.count({ where: { userId: a.parentUserId as string } })).toBe(1)
  })
})

describe("attendance", () => {
  test("25 classes are saved at the same moment: every save answers 200", async () => {
    const gradeLevelId = (await db.gradeLevel.findFirstOrThrow()).id
    const lists: { room: string; ids: string[] }[] = []
    for (let i = 0; i < 25; i++) {
      const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId, name: `M${i}`, nameAr: `M${i}` } })
      const ids: string[] = []
      for (let k = 0; k < 4; k++) {
        const st = await db.student.create({ data: { schoolId, studentNo: `NO-M${i}-${k}`, fullName: `Many ${i} ${k}`, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
        await db.enrollment.create({ data: { studentId: st.id, classRoomId: room.id, academicYearId: yearId } })
        ids.push(st.id)
      }
      lists.push({ room: room.id, ids })
    }
    const res = await Promise.all(lists.map((l) => call(listPOST, "/api/v1/attendance/sessions", { method: "POST", body: { classRoomId: l.room, date: today(), records: l.ids.map((studentId, k) => ({ studentId, status: k === 0 ? "ABSENT" : "PRESENT" })) } })))
    await settle()
    expect(res.map((r) => r.status)).toEqual(lists.map(() => 200))
    expect(await db.attendanceRecord.count({ where: { studentId: { in: lists.flatMap((l) => l.ids) } } })).toBe(100)
  })

  test("an approved absence stays EXCUSED when a single record is saved ABSENT", async () => {
    const c = await child()
    await mark(c.id, "EXCUSED")
    const rec = await db.attendanceRecord.findFirstOrThrow({ where: { studentId: c.id } })
    await db.attendanceRecord.update({ where: { id: rec.id }, data: { approvalStatus: "APPROVED" } })
    const res = await call(recordPATCH, "/api/v1/attendance/records/x", { method: "PATCH", body: { status: "ABSENT" }, params: { id: rec.id } })
    expect(res.status).toBe(200)
    await settle()
    expect((await db.attendanceRecord.findUniqueOrThrow({ where: { id: rec.id } })).status).toBe("EXCUSED")
    expect(await rowsOf(c.id)).toEqual([])
  })

  test("a teacher gets the counts of the class on the screen, and of no class they don't teach", async () => {
    const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: (await db.gradeLevel.findFirstOrThrow()).id, name: "1C", nameAr: "1C", homeroomTeacherId: (await db.employee.findUniqueOrThrow({ where: { userId: teacherUserId } })).id } })
    const c = await child({ room: room.id })
    await mark(c.id, "ABSENT", room.id)
    await signInAs("TEACHER", teacherUserId)
    const get = (q: string) => call(countsGET, `/api/v1/attendance/absence-notices?date=${today()}${q}`)
    expect((await get(`&classRoomId=${room.id}`)).data.notices.told).toBe(1)
    expect((await get("")).data.notices.told).toBeGreaterThan(1)
    expect((await get(`&classRoomId=${otherClassId}`)).status).toBe(403)
    const retry = await call(retryPOST, "/api/v1/attendance/absence-notices", { method: "POST", body: { date: today(), classRoomId: otherClassId } })
    expect(retry.status).toBe(403)
    await signInAs("SCHOOL_ADMIN", adminId)
  })
})

describe("consents, settings and WhatsApp", () => {
  test("the work phone can be saved while the backup's account is closed; a closed account can't be named", async () => {
    const officer = await signInAs("WELFARE_OFFICER"), backup = await signInAs("WELFARE_OFFICER"), closed = await signInAs("WELFARE_OFFICER")
    await db.school.update({ where: { id: schoolId }, data: { welfareOfficerUserId: officer, welfareBackupUserId: backup } })
    await db.user.updateMany({ where: { id: { in: [backup, closed] } }, data: { isActive: false } })
    await signInAs("SCHOOL_ADMIN", adminId)
    const put = (body: object) => call(settingsPUT, "/api/v1/settings", { method: "PUT", body })
    // Exactly what the form sends.
    expect((await put({ welfareOfficerUserId: officer, welfareBackupUserId: backup, welfareWorkPhone: "+967-1-222" })).status).toBe(200)
    expect((await put({ welfareOfficerUserId: closed, welfareBackupUserId: backup, welfareWorkPhone: "" })).status).toBe(422)
    expect((await put({ welfareOfficerUserId: backup, welfareBackupUserId: backup, welfareWorkPhone: "" })).status).toBe(422)
  })

  test("the paper form has guardians and every kind to choose from, and sends nothing until all is chosen", async () => {
    const c = await child({ account: false })
    const res = await call(studentConsentsGET, `/api/v1/consents/${c.id}`, { params: { studentId: c.id } })
    expect(res.data.guardians.map((g: { guardianId: string }) => g.guardianId)).toEqual([c.guardianId])
    expect(res.data.paperKinds.map((k: { key: string }) => k.key)).toEqual(expect.arrayContaining(["WHATSAPP", "AI_HELPER", "PHOTOS_PUBLIC"]))
    expect(buildPaperConsentBody({ studentId: c.id, kind: "AI_HELPER", value: "YES", guardianId: "" })).toBeNull()
    const body = buildPaperConsentBody({ studentId: c.id, kind: "AI_HELPER", value: "YES", guardianId: res.data.guardians[0].guardianId })
    expect((await call(paperPOST, "/api/v1/consents/paper", { method: "POST", body })).status).toBe(201)
    const after = await call(studentConsentsGET, `/api/v1/consents/${c.id}`, { params: { studentId: c.id } })
    expect(after.data.kinds.find((k: { key: string }) => k.key === "AI_HELPER").value).toBe("YES")
  })

  test("the preview counts as many WhatsApp messages as the broadcast sends", async () => {
    await child({ account: false, whatsapp: true })
    const body = { messageId: "preview-broadcast-1", audience: "ALL_PARENTS", messageEn: "Hello all", messageAr: "مرحبا جميعا", channels: ["WHATSAPP"] }
    const preview = await call(previewPOST, "/api/v1/notify/broadcast/preview", { method: "POST", body })
    sent = []
    const real = await call(broadcastPOST, "/api/v1/notify/broadcast", { method: "POST", body })
    expect(real.status).toBe(201)
    // U2: the rows are QUEUED — the sender (forced here) does the sending.
    const { kickOutbox } = await import("@/lib/outbox")
    await kickOutbox({ force: true })
    expect(sent.length).toBeGreaterThan(1)
    expect(preview.data.perChannel.WHATSAPP).toBe(sent.length)
  })

  test("U3: a WhatsApp test message goes only to the signed-in person's own phone — a guardian's phone is refused even when they agreed", async () => {
    // U3 point 10 tightened the old rule: the test button never targets a
    // typed contact, so the consent gate below is exercised by the real
    // sends (the broadcast gate and the outbox pre-send gate) instead.
    const yes = await child({ account: false, whatsapp: true }), no = await child({ account: false })
    const send = (recipient: string) => call(testSendPOST, "/api/v1/integrations/test-send", { method: "POST", body: { channel: "WHATSAPP", recipient } })
    expect((await send(yes.guardian.phone)).status).toBe(403)
    expect((await send(no.guardian.phone)).status).toBe(403)
    expect((await send("+967700999999")).status).toBe(403)
  })

  test("the AI consent says that recordings of the voice go out too, in both languages", async () => {
    const text = await consentTextFor(schoolId, "AI_HELPER")
    expect(text.textEn).toContain("recording of their voice")
    expect(text.textAr).toContain("التسجيل الصوتي")
  })

  test("the student's page says at once why the helper is closed; a parent gets no state", async () => {
    const c = await child()
    const studentUserId = await signInAs("STUDENT")
    await db.student.update({ where: { id: c.id }, data: { userId: studentUserId } })
    const state = async () => [(await call(coachGET, "/api/v1/assistant/study-coach")).data.assistant, (await call(linesGET, "/api/v1/assistant/pronunciation/lines")).data.assistant]
    expect(await state()).toEqual(["AI_OFF", "AI_OFF"])
    await db.setting.createMany({ data: [{ key: "ai.enabled", value: "1" }, { key: "ai.agreementNote", value: "Signed" }, { key: "ai.agreementDate", value: "2026-12-01" }] })
    expect(await state()).toEqual(["AI_CONSENT_REQUIRED", "AI_CONSENT_REQUIRED"])
    await db.consentAnswer.create({ data: { schoolId, kind: "AI_HELPER", subjectKind: "CHILD", studentId: c.id, guardianId: c.guardianId, value: "YES", textVersion: 1, channel: "PAPER" } })
    expect(await state()).toEqual(["READY", "READY"])
    await signInAs("PARENT", c.parentUserId as string)
    expect((await call(coachGET, "/api/v1/assistant/study-coach")).data.assistant).toBeNull()
    await signInAs("SCHOOL_ADMIN", adminId)
  })
})

describe("a blocked guardian and the bus", () => {
  const khalid = { fullName: "Khalid Mohammed", fullNameAr: "خالد محمد", phone: "+967 771 234 567" }

  test.each([
    ["Khalid Mohammed"], ["khalid  MOHAMED"], ["Khalid Mohammed Ali"], ["Khalid Ali Mohammed"], ["Mr. Khalid Mohammed"], ["Khalid"], ["خالد محمد علي"], ["خالد مُحمّد"],
  ])("%s can be the blocked guardian", (name) => {
    expect(matchesBlockedGuardian([khalid], { name })).toBe(true)
  })

  test.each([["Omar Khalid Mohammed"], ["Ali Saleh"], ["عمر خالد محمد"], ["Khaled Nasser"]])("%s is somebody else", (name) => {
    expect(matchesBlockedGuardian([khalid], { name })).toBe(false)
  })

  test("the same phone number matches, with and without the country code", () => {
    expect(matchesBlockedGuardian([khalid], { name: "Somebody", phone: "771234567" })).toBe(true)
    expect(matchesBlockedGuardian([khalid], { name: "Somebody", phone: "٧٧١٢٣٤٥٦٧" })).toBe(true)
    expect(matchesBlockedGuardian([khalid], { name: "Somebody", phone: "771234568" })).toBe(false)
    expect(matchesBlockedGuardian([{ ...khalid, phone: null }], { name: "Somebody", phone: null })).toBe(false)
  })

  test("by phone: only the principal and the roles that manage guardians", () => {
    expect([...PHONE_ROLES].sort()).toEqual(["ADMISSION_OFFICER", "PRINCIPAL", "SCHOOL_ADMIN"])
    expect(mayAllowByPhone(["REGISTRAR"]) || mayAllowByPhone(["ACADEMIC_MANAGER"]) || mayAllowByPhone(["PARENT"])).toBe(false)
  })

  test("a refusal for good leaves the tablet; an expired key or a busy server does not", () => {
    expect([403, 409, 422].every(isFinalRefusal)).toBe(true)
    expect([0, 401, 429, 500, 503].some(isFinalRefusal)).toBe(false)
  })

  test("somebody added before the block is no longer offered and can't take the child; the record names who signed", async () => {
    const c = await child()
    const vehicle = await db.vehicle.create({ data: { schoolId, plateNo: "FIX-1", isActive: true } })
    const route = await db.transportRoute.create({ data: { schoolId, vehicleId: vehicle.id, name: "R", tripStartMorning: "00:00", tripEndMorning: "23:59" } })
    await db.studentTransport.create({ data: { studentId: c.id, routeId: route.id, stopName: "Gate" } })
    const driverKey = (await call(driverKeyPOST, "/api/v1/transport/vehicles/x/driver-key", { method: "POST", params: { id: vehicle.id } })).data.driverKey as string
    const same = await db.transportPickupPerson.create({ data: { schoolId, studentId: c.id, name: `${c.guardian.fullName} Ali`, phone: "+967700123123", relation: "father" } })
    const aunt = await db.transportPickupPerson.create({ data: { schoolId, studentId: c.id, name: "Aunt Huda", phone: "+967700321321", relation: "aunt" } })
    await db.studentGuardian.update({ where: { id: c.linkId }, data: { accessBlocked: true } })

    const manifest = await call(manifestPOST, "/api/v1/transport/device/manifest", { method: "POST", body: { deviceKey: driverKey } })
    const kid = manifest.data.routes[0].students[0]
    expect(kid.pickupList).toEqual([{ pickupPersonId: aunt.id, name: "Aunt Huda" }])

    const sign = (over: object) => call(signPOST, "/api/v1/transport/sign", { method: "POST", body: buildSignBody(driverKey, { studentId: c.id, direction: "DROPOFF", signedByName: "Aunt Huda", signatureData: SIG_PNG, capturedAt: new Date().toISOString(), ...over }) })
    const told = () => db.notification.count({ where: { userId: adminId, title: "Blocked pickup attempt" } })
    const before = await told()
    // An older list on the tablet still has the person.
    expect((await sign({ pickupPersonId: same.id })).status).toBe(403)
    expect((await sign({ allowedByPhone: true, allowedByStaffId: adminId, signedByName: `${c.guardian.fullName} Ali` })).status).toBe(403)
    const registrar = await signInAs("REGISTRAR")
    expect((await sign({ allowedByPhone: true, allowedByStaffId: registrar, signedByName: "Uncle Nasser" })).status).toBe(403)
    expect(await told()).toBe(before + 2)

    // A tablet that sends the child's name: the list decides who signed.
    expect((await sign({ pickupPersonId: aunt.id, signedByName: "Fix Kid" })).status).toBe(201)
    await signInAs("SCHOOL_ADMIN", adminId)
    const list = await call(signaturesGET, "/api/v1/transport/signatures")
    expect(list.data.handovers[0].signedByName).toBe("Aunt Huda")

    // The office sees who no longer counts and why; a teacher sees the list in force.
    const office = await call(pickupGET, "/api/v1/transport/students/x/pickup-people", { params: { id: c.id } })
    expect(office.data.added.map((p: { name: string; blocked?: boolean }) => [p.name, p.blocked ?? false])).toEqual(expect.arrayContaining([[same.name, true], ["Aunt Huda", false]]))
    await signInAs("TEACHER", teacherUserId)
    const teacher = await call(pickupGET, "/api/v1/transport/students/x/pickup-people", { params: { id: c.id } })
    expect(teacher.data.added.map((p: { name: string }) => p.name)).toEqual(["Aunt Huda"])
    await signInAs("SCHOOL_ADMIN", adminId)
  })
})
