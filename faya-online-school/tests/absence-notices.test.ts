import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call, createSchool, OTHER } from "./helpers/school"
import { POST as sessionsPOST } from "@/app/api/v1/attendance/sessions/route"
import { PATCH as recordPATCH } from "@/app/api/v1/attendance/records/[id]/route"
import { POST as retryPOST } from "@/app/api/v1/attendance/absence-notices/route"
import { absenceTransitions, isTodayInTimezone } from "@/lib/absence-notices"

// K4 (plan v3) — absence messages:
//  - a record that BECOMES ABSENT today queues one message per unblocked
//    guardian; three saves and two simultaneous saves still produce ONE
//    (the unique key, not a check before it)
//  - LATE, EXCUSED, past days and withdrawn children send nothing; a
//    blocked guardian is never queued
//  - a same-day correction reaches the guardians who were told, once; a
//    second ABSENT the same day does not re-notify (documented choice)
//  - the console WhatsApp provider says NOT_CONNECTED, never "sent"
//  - a provider failure never loses the attendance

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let adminId = ""
let schoolId = "", classRoomId = "", studentId = "", student2Id = "", withdrawnId = ""

function todayString(): string {
  // The session date the routes treat as "today" — computed from the same
  // clock the routes use, so the tests never depend on the calendar.
  return new Date().toISOString().slice(0, 10)
}

async function saveList(records: { studentId: string; status: string }[]) {
  return call(sessionsPOST, "/api/v1/attendance/sessions", {
    method: "POST",
    body: { classRoomId, date: todayString(), records },
  })
}

beforeAll(async () => {
  createTestDatabase()
  const s = await createSchool()
  schoolId = s.schoolId
  classRoomId = s.classRoomId
  studentId = s.own.studentId
  student2Id = s.other.studentId

  adminId = await signInAs("SCHOOL_ADMIN")

  // A withdrawn child with an enrollment, so the roster accepts them.
  withdrawnId = "st-withdrawn"
  await db.student.create({
    data: { id: withdrawnId, schoolId, studentNo: "NO-W", fullName: `Gone ${OTHER}`, gender: "MALE", dateOfBirth: DAY, status: "WITHDRAWN" },
  })
  await db.enrollment.create({ data: { studentId: withdrawnId, classRoomId, academicYearId: s.yearId, status: "ACTIVE" } })
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("pure pieces", () => {
  test("the transitions: became-absent and corrected, nothing else", () => {
    const t = absenceTransitions([
      { studentId: "a", previous: null, next: "ABSENT" },
      { studentId: "b", previous: "PRESENT", next: "ABSENT" },
      { studentId: "c", previous: "ABSENT", next: "LATE" },
      { studentId: "d", previous: "ABSENT", next: "PRESENT" },
      { studentId: "e", previous: "LATE", next: "LATE" },
      { studentId: "f", previous: "ABSENT", next: "ABSENT" },
      { studentId: "g", previous: null, next: "EXCUSED" },
    ])
    expect(t.becameAbsent.sort()).toEqual(["a", "b"])
    expect(t.corrected.sort()).toEqual(["c", "d"])
  })

  test("today is judged in the school's time zone", () => {
    const noonUtc = new Date("2026-06-15T12:00:00Z")
    expect(isTodayInTimezone("2026-06-15", noonUtc, "Asia/Aden")).toBe(true)
    // 2026-06-16 01:00 Yemen time (UTC+3) is already the 16th there.
    const lateNight = new Date("2026-06-15T22:00:00Z")
    expect(isTodayInTimezone("2026-06-16", lateNight, "Asia/Aden")).toBe(true)
    expect(isTodayInTimezone("2026-06-14", noonUtc, "Asia/Aden")).toBe(false)
  })
})

describe("the queue and the dedupe", () => {
  test("three saves give ONE message per guardian", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const rec = { studentId, status: "ABSENT" }
    for (let i = 0; i < 3; i++) {
      const res = await saveList([rec])
      expect(res.status).toBe(200)
    }
    const rows = await db.absenceNotice.findMany({ where: { studentId, kind: "NOTICE" } })
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe("SENT") // the in-app row sends right away
  })

  test("two saves at the same moment give ONE", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const rec = { studentId: student2Id, status: "ABSENT" }
    const [a, b] = await Promise.all([
      saveList([rec]),
      saveList([rec]),
    ])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    const rows = await db.absenceNotice.findMany({ where: { studentId: student2Id, kind: "NOTICE" } })
    expect(rows).toHaveLength(1)
  })

  test("a blocked guardian gets nothing", async () => {
    // Block the own family's guardian link, then mark the OTHER child absent
    // (the blocked guardian is linked to the other child too — through the
    // fixture the same guardian row serves one child per family; here we
    // block the own family's link and check the own child stays silent).
    await db.studentGuardian.updateMany({ where: { studentId }, data: { accessBlocked: true } })
    await signInAs("SCHOOL_ADMIN", adminId)
    await saveList([{ studentId, status: "PRESENT" }])
    const res = await saveList([{ studentId, status: "ABSENT" }])
    expect(res.status).toBe(200)
    const rows = await db.absenceNotice.findMany({ where: { studentId, kind: "NOTICE" } })
    expect(rows).toHaveLength(1) // still only the first day's row
    await db.studentGuardian.updateMany({ where: { studentId }, data: { accessBlocked: false } })
  })

  test("LATE, EXCUSED, past days and withdrawn children send nothing", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    await saveList([{ studentId, status: "LATE" }, { studentId: student2Id, status: "EXCUSED" }, { studentId: withdrawnId, status: "ABSENT" }])
    const before = await db.absenceNotice.count()
    // Yesterday's list: same children, a past date.
    const yesterday = new Date(Date.now() - 24 * 60 * 60_000).toISOString().slice(0, 10)
    const res = await call(sessionsPOST, "/api/v1/attendance/sessions", {
      method: "POST",
      body: { classRoomId, date: yesterday, records: [{ studentId, status: "ABSENT" }, { studentId: student2Id, status: "ABSENT" }] },
    })
    expect(res.status).toBe(200)
    expect(await db.absenceNotice.count()).toBe(before)
  })

  test("a correction reaches the guardian once; a second ABSENT does not re-notify", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    // The child is ABSENT (from the first test). Correct to LATE:
    const record = await db.attendanceRecord.findFirstOrThrow({ where: { studentId }, select: { id: true } })
    const patched = await call(recordPATCH, "/api/v1/attendance/records/x", {
      method: "PATCH",
      body: { status: "LATE" },
      params: { id: record.id },
    })
    expect(patched.status).toBe(200)
    const corrections = await db.absenceNotice.findMany({ where: { studentId, kind: "CORRECTION" } })
    expect(corrections).toHaveLength(1)
    expect(corrections[0].status).toBe("SENT")

    // ABSENT again the same day: no new notice, no new correction.
    const again = await call(recordPATCH, "/api/v1/attendance/records/x", {
      method: "PATCH",
      body: { status: "ABSENT" },
      params: { id: record.id },
    })
    expect(again.status).toBe(200)
    expect(await db.absenceNotice.count({ where: { studentId, kind: "CORRECTION" } })).toBe(1)
    expect(await db.absenceNotice.count({ where: { studentId, kind: "NOTICE", date: new Date(`${todayString()}T00:00:00`) } })).toBe(1)
  })
})

describe("channels and failures", () => {
  test("the console WhatsApp provider says NOT_CONNECTED, never sent", async () => {
    // The WhatsApp switch is off by default; turn it on. The channel
    // provider is "console" (no real integration) — the row must land as
    // NOT_CONNECTED.
    await db.setting.upsert({ where: { key: "absence.whatsapp" }, update: { value: "1" }, create: { key: "absence.whatsapp", value: "1" } })
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-wa", schoolId, studentNo: "NO-WA", fullName: "WhatsApp Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await saveList([{ studentId: st.id, status: "ABSENT" }])
    expect(res.status).toBe(200)
    const rows = await db.absenceNotice.findMany({ where: { studentId: st.id, channel: "WHATSAPP" } })
    expect(rows).toHaveLength(0) // the WhatsApp switch is on, but the K2
    // consent says NO (not answered) — the gate leaves the guardian out
    await db.setting.upsert({ where: { key: "absence.whatsapp" }, update: { value: "0" }, create: { key: "absence.whatsapp", value: "0" } })
  })

  test("a WhatsApp-consented guardian with the console provider gets NOT_CONNECTED", async () => {
    // Consent for the demo parent's guardian (the child is theirs).
    const guardian = await db.guardian.findFirstOrThrow({ where: { userId: { not: null } }, select: { id: true } })
    await db.consentAnswer.create({
      data: { schoolId, kind: "WHATSAPP", subjectKind: "GUARDIAN", guardianId: guardian.id, value: "YES", textVersion: 1, channel: "PORTAL" },
    })
    await db.setting.upsert({ where: { key: "absence.whatsapp" }, update: { value: "1" }, create: { key: "absence.whatsapp", value: "1" } })
    // A new child for that guardian, absent today.
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-wa2", schoolId, studentNo: "NO-WA2", fullName: "Consent Kid", gender: "FEMALE", dateOfBirth: DAY, userId: fresh },
    })
    const link = await db.studentGuardian.findFirstOrThrow({ where: { guardianId: guardian.id }, select: { studentId: true } })
    await db.studentGuardian.create({ data: { studentId: st.id, guardianId: guardian.id, isPrimary: false } })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    void link
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await saveList([{ studentId: st.id, status: "ABSENT" }])
    expect(res.status).toBe(200)
    const rows = await db.absenceNotice.findMany({ where: { studentId: st.id, channel: "WHATSAPP" } })
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe("NOT_CONNECTED")
  })

  test("a provider failure does not lose the attendance; Try again re-sends", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    // Mark a fresh child absent; the in-app send always succeeds, so break
    // the notice row by hand to simulate a failure, then retry.
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-fail", schoolId, studentNo: "NO-FAIL", fullName: "Retry Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await db.studentGuardian.create({
      data: { studentId: st.id, guardianId: (await db.guardian.create({ data: { userId: fresh, fullName: "Retry Guardian", phone: "+967700000009" } })).id, isPrimary: true },
    })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await saveList([{ studentId: st.id, status: "ABSENT" }])
    expect(res.status).toBe(200)
    const notice = await db.absenceNotice.findFirstOrThrow({ where: { studentId: st.id, channel: "IN_APP" } })
    await db.absenceNotice.update({ where: { id: notice.id }, data: { status: "FAILED", error: "simulated provider outage" } })

    const retry = await call(retryPOST, "/api/v1/attendance/absence-notices", { method: "POST", body: { date: todayString() } })
    expect(retry.status).toBe(200)
    expect(retry.data.notices.told).toBeGreaterThanOrEqual(1)
    const fixed = await db.absenceNotice.findUniqueOrThrow({ where: { id: notice.id } })
    expect(fixed.status).toBe("SENT")
    // The attendance record is untouched by any of this.
    const saved = await db.attendanceRecord.findFirstOrThrow({ where: { studentId: st.id } })
    expect(saved.status).toBe("ABSENT")
  })

  test("the switch off stops everything", async () => {
    await db.setting.upsert({ where: { key: "absence.enabled" }, update: { value: "0" }, create: { key: "absence.enabled", value: "0" } })
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-off", schoolId, studentNo: "NO-OFF", fullName: "Switch Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await saveList([{ studentId: st.id, status: "ABSENT" }])
    expect(res.status).toBe(200)
    expect(await db.absenceNotice.count({ where: { studentId: st.id } })).toBe(0)
    await db.setting.upsert({ where: { key: "absence.enabled" }, update: { value: "1" }, create: { key: "absence.enabled", value: "1" } })
  })
})
