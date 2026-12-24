import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, type TestSchool } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as saveRoll } from "@/app/api/v1/attendance/sessions/route"

// Saving a day's roll again must not lose what else is known about that day.

jest.setTimeout(60_000)

let s: TestSchool
const at = (time: string) => new Date(`2026-12-01T${time}:00`)
const record = (studentId: string) => db.attendanceRecord.findFirstOrThrow({ where: { sessionId: s.sessionId, studentId } })
const save = (records: { studentId: string; status: string; note?: string }[], date = "2026-12-01") =>
  call(saveRoll, "/x", { method: "POST", body: { classRoomId: s.classRoomId, date, records } })

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  const approver = await signInAs("PRINCIPAL")
  await db.attendanceRecord.updateMany({
    where: { sessionId: s.sessionId, studentId: s.own.studentId },
    data: { status: "EXCUSED", absenceReason: "Clinic", note: "Called home", approvalStatus: "APPROVED", approvedById: approver, checkInAt: at("08:00"), checkOutAt: at("10:30"), minutesLate: 7 },
  })
  await signInAs("TEACHER", s.teacherA.userId)
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

it("keeps the reason, approval and times of the same record", async () => {
  const before = await record(s.own.studentId)
  const res = await save([{ studentId: s.own.studentId, status: "EXCUSED" }, { studentId: s.other.studentId, status: "PRESENT" }])
  expect(res.status).toBe(200)
  expect(await record(s.own.studentId)).toEqual(before)
  const other = await record(s.other.studentId)
  expect(other).toMatchObject({ status: "PRESENT", approvalStatus: "PENDING" })
  expect(other.absenceReason).toContain("Reason")
  expect((await db.attendanceSession.findUniqueOrThrow({ where: { id: s.sessionId } })).note).toContain("Class note")
})

it("keeps an approved absence excused when an older roll says absent", async () => {
  await save([{ studentId: s.own.studentId, status: "ABSENT" }])
  expect(await record(s.own.studentId)).toMatchObject({ status: "EXCUSED", approvalStatus: "APPROVED", absenceReason: "Clinic" })
})

it("keeps the records of students who are not on the submitted list", async () => {
  await save([{ studentId: s.own.studentId, status: "LATE" }])
  expect(await db.attendanceRecord.count({ where: { sessionId: s.sessionId } })).toBe(2)
  expect((await record(s.own.studentId)).status).toBe("LATE")
})

it("changes nothing when one record cannot be saved", async () => {
  const before = await db.attendanceRecord.findMany({ where: { sessionId: s.sessionId }, orderBy: { id: "asc" } })
  // The database itself refuses the second student.
  await db.$executeRawUnsafe(
    `CREATE TRIGGER refuse BEFORE UPDATE ON "AttendanceRecord" WHEN NEW."studentId" = '${s.other.studentId}' BEGIN SELECT RAISE(ABORT, 'refused'); END`
  )
  await db.$executeRawUnsafe(
    `CREATE TRIGGER refuse_new BEFORE INSERT ON "AttendanceRecord" WHEN NEW."studentId" = '${s.other.studentId}' BEGIN SELECT RAISE(ABORT, 'refused'); END`
  )
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined)
  const res = await save([{ studentId: s.own.studentId, status: "PRESENT" }, { studentId: s.other.studentId, status: "ABSENT" }])
  log.mockRestore()
  await db.$executeRawUnsafe("DROP TRIGGER refuse")
  await db.$executeRawUnsafe("DROP TRIGGER refuse_new")
  expect(res.status).toBe(500)
  expect(await db.attendanceRecord.findMany({ where: { sessionId: s.sessionId }, orderBy: { id: "asc" } })).toEqual(before)
})

it("creates a new day's roll", async () => {
  expect((await save([{ studentId: s.own.studentId, status: "PRESENT", note: "Early" }], "2026-12-02")).status).toBe(200)
  const day = await db.attendanceSession.findFirstOrThrow({ where: { classRoomId: s.classRoomId, date: new Date("2026-12-02T00:00:00") }, include: { records: true } })
  expect(day.records).toHaveLength(1)
  expect(day.records[0]).toMatchObject({ status: "PRESENT", note: "Early" })
})
