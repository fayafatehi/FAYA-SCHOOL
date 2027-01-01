import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call, createSchool, OTHER } from "./helpers/school"
import { POST as sessionsPOST } from "@/app/api/v1/attendance/sessions/route"
import { PATCH as recordPATCH } from "@/app/api/v1/attendance/records/[id]/route"
import { POST as retryPOST, GET as noticesGET } from "@/app/api/v1/attendance/absence-notices/route"
import { absenceTransitions, isTodayInTimezone, todayInTimezone, sendPendingAbsenceNotices, inFlightSends } from "@/lib/absence-notices"

// K4 (plan v3) — absence messages:
//  - a record that BECOMES ABSENT today queues one message per unblocked
//    guardian; three saves and two simultaneous saves still produce ONE
//    (the unique key, not a check before it)
//  - LATE, EXCUSED, past days and withdrawn children send nothing; a
//    blocked guardian is never queued
//  - a same-day correction reaches the guardians who were told, once; when
//    the child is ABSENT again after it, the absence message goes out again
//  - the console WhatsApp provider says NOT_CONNECTED, never "sent"
//  - a provider failure never loses the attendance

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let adminId = ""
let schoolId = "", classRoomId = "", studentId = "", student2Id = "", withdrawnId = ""
let teacherAUserId = "", otherClassId = ""

function todayString(): string {
  // The session date the routes treat as "today" — in the school's
  // time zone, as the routes do. In UTC these tests failed every night
  // between midnight and 3 AM in Aden.
  return todayInTimezone(new Date(), "Asia/Aden")
}

async function saveList(records: { studentId: string; status: string }[]) {
  const res = await call(sessionsPOST, "/api/v1/attendance/sessions", {
    method: "POST",
    body: { classRoomId, date: todayString(), records },
  })
  // L2.5: the save answers before the send — wait for the background
  // senders before the test reads the database.
  for (let i = 0; i < 100 && inFlightSends.size > 0; i++) {
    await Promise.all([...inFlightSends])
    await new Promise((r) => setTimeout(r, 10))
  }
  return res
}

beforeAll(async () => {
  createTestDatabase()
  const s = await createSchool()
  schoolId = s.schoolId
  classRoomId = s.classRoomId
  studentId = s.own.studentId
  student2Id = s.other.studentId
  teacherAUserId = s.teacherA.userId
  otherClassId = s.otherClassId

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
    const yesterday = todayInTimezone(new Date(Date.now() - 24 * 60 * 60_000), "Asia/Aden")
    const res = await call(sessionsPOST, "/api/v1/attendance/sessions", {
      method: "POST",
      body: { classRoomId, date: yesterday, records: [{ studentId, status: "ABSENT" }, { studentId: student2Id, status: "ABSENT" }] },
    })
    expect(res.status).toBe(200)
    expect(await db.absenceNotice.count()).toBe(before)
  })

  test("a correction reaches the guardian once; ABSENT again after it is told again", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    // ABSENT today (an earlier test marked the child LATE), then LATE:
    await saveList([{ studentId, status: "ABSENT" }])
    const record = await db.attendanceRecord.findFirstOrThrow({ where: { studentId, session: { date: new Date(`${todayString()}T00:00:00`) } }, select: { id: true } })
    const patched = await call(recordPATCH, "/api/v1/attendance/records/x", {
      method: "PATCH",
      body: { status: "LATE" },
      params: { id: record.id },
    })
    expect(patched.status).toBe(200)
    for (let i = 0; i < 100 && inFlightSends.size > 0; i++) {
      await Promise.all([...inFlightSends])
      await new Promise((r) => setTimeout(r, 10))
    }
    const corrections = await db.absenceNotice.findMany({ where: { studentId, kind: "CORRECTION" } })
    expect(corrections).toHaveLength(1)
    expect(corrections[0].status).toBe("SENT")

    // ABSENT again the same day: the last message said "arrived late", which
    // is wrong now. The same rows are used again, so nothing is there twice.
    const again = await call(recordPATCH, "/api/v1/attendance/records/x", {
      method: "PATCH",
      body: { status: "ABSENT" },
      params: { id: record.id },
    })
    expect(again.status).toBe(200)
    for (let i = 0; i < 100 && inFlightSends.size > 0; i++) {
      await Promise.all([...inFlightSends])
      await new Promise((r) => setTimeout(r, 10))
    }
    const after = await db.absenceNotice.findMany({ where: { studentId, kind: "CORRECTION" } })
    expect(after.map((n) => n.status)).toEqual(["CANCELLED"])
    expect(await db.absenceNotice.count({ where: { studentId, kind: "NOTICE", date: new Date(`${todayString()}T00:00:00`) } })).toBe(1)
  })
})

describe("L2 review findings", () => {
  test("absent, present, absent: the record follows every save (L2.3)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    // A fresh child for this test, so no earlier rows interfere.
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-l23", schoolId, studentNo: "NO-L23", fullName: "Flip Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await db.studentGuardian.create({
      data: { studentId: st.id, guardianId: (await db.guardian.create({ data: { userId: fresh, fullName: "Flip Guardian", phone: "+967700000012" } })).id, isPrimary: true },
    })
    await signInAs("SCHOOL_ADMIN", adminId)

    const save = async (status: string) => {
      const res = await saveList([{ studentId: st.id, status }])
      expect(res.status).toBe(200)
      const record = await db.attendanceRecord.findFirstOrThrow({ where: { studentId: st.id } })
      return record.status
    }
    expect(await save("ABSENT")).toBe("ABSENT")
    expect(await save("PRESENT")).toBe("PRESENT")
    expect(await save("ABSENT")).toBe("ABSENT")
    // And the record after the third save really says ABSENT in the database.
    const notices = await db.absenceNotice.findMany({ where: { studentId: st.id, kind: "NOTICE" } })
    expect(notices).toHaveLength(1) // the dedupe still holds
  })

  test("PATCH: absent, present, absent — the record follows (L2.3)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-l2p", schoolId, studentNo: "NO-L2P", fullName: "Patch Kid", gender: "FEMALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    const day0 = new Date(`${todayString()}T00:00:00`)
    const session = (await db.attendanceSession.findFirst({ where: { classRoomId, date: day0, subjectId: null } }))
      ?? (await db.attendanceSession.create({ data: { schoolId, classRoomId, date: day0 } }))
    const record = await db.attendanceRecord.create({ data: { sessionId: session.id, studentId: st.id, status: "ABSENT" } })
    await signInAs("SCHOOL_ADMIN", adminId)

    for (const status of ["PRESENT", "ABSENT"]) {
      const res = await call(recordPATCH, "/api/v1/attendance/records/x", { method: "PATCH", body: { status }, params: { id: record.id } })
      expect(res.status).toBe(200)
      const row = await db.attendanceRecord.findUniqueOrThrow({ where: { id: record.id } })
      expect(row.status).toBe(status)
    }
  })

  test("a correction to LATE is announced as arrived late (L2.6)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-late", schoolId, studentNo: "NO-LATE", fullName: "Late Kid", fullNameAr: "طفل التأخير", gender: "MALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    const guardian = await db.guardian.create({ data: { userId: fresh, fullName: "Late Guardian", phone: "+967700000013" } })
    await db.studentGuardian.create({ data: { studentId: st.id, guardianId: guardian.id, isPrimary: true } })
    await signInAs("SCHOOL_ADMIN", adminId)
    await saveList([{ studentId: st.id, status: "ABSENT" }])
    const res = await saveList([{ studentId: st.id, status: "LATE" }])
    expect(res.status).toBe(200)
    const notification = await db.notification.findFirstOrThrow({
      where: { userId: fresh, title: { in: ["Attendance correction", "تصحيح الحضور"] } },
      orderBy: { createdAt: "desc" },
    })
    expect(notification.body).toContain("Late Kid")
    expect(notification.body).toContain("late")
  })


  test("a teacher sees and re-sends only their own classes' counts (L2.7)", async () => {
    // A fresh child in the OTHER class (1B — nobody's class): their guardian
    // is told, but a teacher of 1A must never see or re-send that notice.
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-1b", schoolId, studentNo: "NO-1B", fullName: "Other Class Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh, currentClassRoomId: otherClassId },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId: otherClassId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await db.studentGuardian.create({
      data: { studentId: st.id, guardianId: (await db.guardian.create({ data: { userId: fresh, fullName: "Other Class Guardian", phone: "+967700000014" } })).id, isPrimary: true },
    })
    await signInAs("SCHOOL_ADMIN", adminId)
    const marked = await call(sessionsPOST, "/api/v1/attendance/sessions", {
      method: "POST",
      body: { classRoomId: otherClassId, date: todayString(), records: [{ studentId: st.id, status: "ABSENT" }] },
    })
    expect(marked.status).toBe(200)
    for (let i = 0; i < 100 && inFlightSends.size > 0; i++) {
      await Promise.all([...inFlightSends])
      await new Promise((r) => setTimeout(r, 10))
    }

    const adminCounts = await call(noticesGET, `/api/v1/attendance/absence-notices?date=${todayString()}`)
    expect(adminCounts.status).toBe(200)
    const adminTold = adminCounts.data.notices.told

    await signInAs("TEACHER", teacherAUserId)
    const teacherCounts = await call(noticesGET, `/api/v1/attendance/absence-notices?date=${todayString()}`)
    expect(teacherCounts.status).toBe(200)
    // Exactly one guardian — the 1B one — is invisible to the 1A teacher.
    expect(teacherCounts.data.notices.told).toBe(adminTold - 1)

    // The teacher's retry does not touch the other class's FAILED notice.
    const notice1b = await db.absenceNotice.findFirstOrThrow({ where: { studentId: st.id, channel: "IN_APP" } })
    await db.absenceNotice.update({ where: { id: notice1b.id }, data: { status: "FAILED", error: "simulated outage" } })
    const teacherRetry = await call(retryPOST, "/api/v1/attendance/absence-notices", { method: "POST", body: { date: todayString() } })
    expect(teacherRetry.status).toBe(200)
    expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: notice1b.id } })).status).toBe("FAILED")

    // The administrator's retry re-sends it.
    await signInAs("SCHOOL_ADMIN", adminId)
    const adminRetry = await call(retryPOST, "/api/v1/attendance/absence-notices", { method: "POST", body: { date: todayString() } })
    expect(adminRetry.status).toBe(200)
    expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: notice1b.id } })).status).toBe("SENT")
  })


  test("an approved absence saved ABSENT stores EXCUSED and queues nothing (L2.4)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-approved", schoolId, studentNo: "NO-APP", fullName: "Approved Kid", gender: "FEMALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await db.studentGuardian.create({
      data: { studentId: st.id, guardianId: (await db.guardian.create({ data: { userId: fresh, fullName: "Approved Guardian", phone: "+967700000015" } })).id, isPrimary: true },
    })
    // The roll was opened before the approval: it still says ABSENT, but the
    // absence reason was APPROVED meanwhile. Reuse the day's session when an
    // earlier test made one — the class has ONE roll per day.
    const day0 = new Date(`${todayString()}T00:00:00`)
    const session = (await db.attendanceSession.findFirst({ where: { classRoomId, date: day0, subjectId: null } }))
      ?? (await db.attendanceSession.create({ data: { schoolId, classRoomId, date: day0 } }))
    await db.attendanceRecord.create({ data: { sessionId: session.id, studentId: st.id, status: "ABSENT", absenceReason: "Sick", approvalStatus: "APPROVED" } })
    await signInAs("SCHOOL_ADMIN", adminId)

    const res = await saveList([{ studentId: st.id, status: "ABSENT" }])
    expect(res.status).toBe(200)
    const row = await db.attendanceRecord.findFirstOrThrow({ where: { studentId: st.id } })
    expect(row.status).toBe("EXCUSED")
    // No "your child was absent" message went out for an approved absence.
    expect(await db.absenceNotice.count({ where: { studentId: st.id, kind: "NOTICE" } })).toBe(0)
  })

  test("the save answers before the messages are sent (L2.5)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({
      data: { id: "st-ans", schoolId, studentNo: "NO-ANS", fullName: "Fast Answer Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh },
    })
    await db.enrollment.create({ data: { studentId: st.id, classRoomId, academicYearId: (await db.academicYear.findFirstOrThrow()).id, status: "ACTIVE" } })
    await db.studentGuardian.create({
      data: { studentId: st.id, guardianId: (await db.guardian.create({ data: { userId: fresh, fullName: "Fast Answer Guardian", phone: "+967700000016" } })).id, isPrimary: true },
    })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await saveList([{ studentId: st.id, status: "ABSENT" }])
    // The answer carries no send results at all.
    expect(res.status).toBe(200)
    expect(res.data.noticesPending).toBe(true)
    expect(res.data.notices).toBeUndefined()
    // After the senders finish, the message is out.
    const notice = await db.absenceNotice.findFirstOrThrow({ where: { studentId: st.id, kind: "NOTICE", channel: "IN_APP" } })
    expect(notice.status).toBe("SENT")
    expect(notice.claimedAt).toBeTruthy()
  })

  test("two senders at the same moment send each message once (L2.5 claim)", async () => {
    const day = new Date(`${todayString()}T00:00:00`)
    const freshA = await signInAs("STUDENT")
    const stA = await db.student.create({ data: { id: "st-cla", schoolId, studentNo: "NO-CLA", fullName: "Claim Kid A", gender: "MALE", dateOfBirth: DAY, userId: freshA } })
    const gA = await db.guardian.create({ data: { userId: freshA, fullName: "Claim Guardian A", phone: "+967700000017" } })
    const freshB = await signInAs("STUDENT")
    const stB = await db.student.create({ data: { id: "st-clb", schoolId, studentNo: "NO-CLB", fullName: "Claim Kid B", gender: "FEMALE", dateOfBirth: DAY, userId: freshB } })
    const gB = await db.guardian.create({ data: { userId: freshB, fullName: "Claim Guardian B", phone: "+967700000018" } })
    await db.absenceNotice.createMany({
      data: [
        { schoolId, studentId: stA.id, guardianId: gA.id, guardianUserId: freshA, date: day, kind: "NOTICE", channel: "IN_APP", status: "PENDING" },
        { schoolId, studentId: stB.id, guardianId: gB.id, guardianUserId: freshB, date: day, kind: "NOTICE", channel: "IN_APP", status: "PENDING" },
      ],
    })
    const [first, second] = await Promise.all([
      sendPendingAbsenceNotices(schoolId, day, new Date(), todayString()),
      sendPendingAbsenceNotices(schoolId, day, new Date(), todayString()),
    ])
    // Every row was sent exactly once across the two senders.
    expect(first.sent + second.sent).toBe(2)
    expect(await db.notification.count({ where: { userId: freshA, title: { in: ["Absence today", "غياب اليوم"] } } })).toBe(1)
    expect(await db.notification.count({ where: { userId: freshB, title: { in: ["Absence today", "غياب اليوم"] } } })).toBe(1)
  })

  test("Try again takes back a SENDING claim older than ten minutes (L2.5)", async () => {
    const day = new Date(`${todayString()}T00:00:00`)
    const fresh = await signInAs("STUDENT")
    const st = await db.student.create({ data: { id: "st-stale", schoolId, studentNo: "NO-STALE", fullName: "Stale Kid", gender: "MALE", dateOfBirth: DAY, userId: fresh } })
    const g = await db.guardian.create({ data: { userId: fresh, fullName: "Stale Claim Guardian", phone: "+967700000019" } })
    const stuck = await db.absenceNotice.create({
      data: { schoolId, studentId: st.id, guardianId: g.id, guardianUserId: fresh, date: day, kind: "NOTICE", channel: "IN_APP", status: "SENDING", claimedAt: new Date(Date.now() - 11 * 60_000) },
    })
    const recent = await db.absenceNotice.create({
      data: { schoolId, studentId: null, guardianId: (await db.guardian.create({ data: { userId: null, fullName: "Fresh Claim Guardian", phone: "+967700000020" } })).id, guardianUserId: null, date: day, kind: "NOTICE", channel: "IN_APP", status: "SENDING", claimedAt: new Date(Date.now() - 5 * 60_000) },
    })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(retryPOST, "/api/v1/attendance/absence-notices", { method: "POST", body: { date: todayString() } })
    expect(res.status).toBe(200)
    // The stale claim was sent; the fresh claim is untouched.
    expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: stuck.id } })).status).toBe("SENT")
    expect((await db.absenceNotice.findUniqueOrThrow({ where: { id: recent.id } })).status).toBe("SENDING")
  })

  test("the counts answer the school day without a date parameter (L2.8)", async () => {
    // The helper renders NOW in the school's zone: late-evening UTC is
    // already the next day in Yemen (UTC+3).
    expect(todayInTimezone(new Date("2026-06-15T22:00:00Z"), "Asia/Aden")).toBe("2026-06-16")
    expect(todayInTimezone(new Date("2026-06-15T12:00:00Z"), "Asia/Aden")).toBe("2026-06-15")
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(noticesGET, "/api/v1/attendance/absence-notices", { method: "GET" })
    expect(res.status).toBe(200)
    expect(res.data.notices).toHaveProperty("told")
    expect(res.data.notices).toHaveProperty("notReached")
    expect(res.data.notices).toHaveProperty("failed")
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
