import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as promotePOST } from "@/app/api/v1/students/promote/route"

// A student with no attendance records is never promoted or held back by
// itself. Staff decide each one, and nothing happens to the others.

jest.setTimeout(120_000)

const DAY = new Date("2026-01-10T00:00:00")

async function enrolled(no: string, attendance?: "PRESENT" | "ABSENT") {
  const s = await db.student.create({ data: { schoolId: "school", studentNo: no, fullName: no, gender: "MALE", dateOfBirth: DAY, currentClassRoomId: "old1" } })
  await db.enrollment.create({ data: { studentId: s.id, classRoomId: "old1", academicYearId: "y1", status: "ACTIVE" } })
  if (attendance) await db.attendanceRecord.create({ data: { sessionId: "session", studentId: s.id, status: attendance } })
  return s.id
}

let good: string, absent: string, promoteMe: string, holdMe: string, undecided: string

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "P", nameAr: "P", code: "P" } })
  await db.academicYear.create({ data: { id: "y1", schoolId: "school", name: "Y1", nameAr: "Y1", startDate: new Date("2026-01-01"), endDate: new Date("2026-06-30"), isActive: true } })
  await db.academicYear.create({ data: { id: "y2", schoolId: "school", name: "Y2", nameAr: "Y2", startDate: new Date("2026-09-01"), endDate: new Date("2027-06-30") } })
  for (const level of [1, 2]) await db.gradeLevel.create({ data: { id: `g${level}`, schoolId: "school", name: `G${level}`, nameAr: `G${level}`, level } })
  const room = (id: string, academicYearId: string, gradeLevelId: string) => db.classRoom.create({ data: { id, schoolId: "school", academicYearId, gradeLevelId, name: id, nameAr: id } })
  await room("old1", "y1", "g1")
  await room("new1", "y2", "g1")
  await room("new2", "y2", "g2")
  await db.attendanceSession.create({ data: { id: "session", schoolId: "school", classRoomId: "old1", date: DAY } })
  good = await enrolled("GOOD", "PRESENT")
  absent = await enrolled("ABSENT", "ABSENT")
  promoteMe = await enrolled("PROMOTE-ME")
  holdMe = await enrolled("HOLD-ME")
  undecided = await enrolled("UNDECIDED")
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const promote = (body: object) =>
  call(promotePOST, "/x", { method: "POST", body: { sourceYearId: "y1", targetYearId: "y2", mappings: [{ fromClassId: "old1", toClassId: "new2" }], ...body } })
const classOf = async (id: string) => (await db.student.findUniqueOrThrow({ where: { id } })).currentClassRoomId

it("lists students without attendance for manual review and writes nothing in the preview", async () => {
  const res = await promote({ dryRun: true })
  expect(res.data.counts).toEqual({ promote: 1, heldBack: 1, skipped: 0, manualReview: 3 })
  expect(await db.enrollment.count({ where: { academicYearId: "y2" } })).toBe(0)
})

it("moves only the students the rule or staff decided", async () => {
  const res = await promote({
    dryRun: false,
    // The last one tries to overrule the attendance rule, and is ignored.
    reviews: [{ studentId: promoteMe, decision: "PROMOTE" }, { studentId: holdMe, decision: "HELD_BACK" }, { studentId: absent, decision: "PROMOTE" }],
  })
  expect(res.data.counts).toEqual({ promote: 2, heldBack: 2, skipped: 0, manualReview: 1 })
  expect([await classOf(good), await classOf(absent), await classOf(promoteMe), await classOf(holdMe), await classOf(undecided)]).toEqual(["new2", "new1", "new2", "new1", "old1"])

  const left = await db.enrollment.findMany({ where: { studentId: undecided } })
  expect(left.map((e) => [e.academicYearId, e.status])).toEqual([["y1", "ACTIVE"]])
  const audit = JSON.parse((await db.auditLog.findFirstOrThrow({ where: { action: "PROMOTE" } })).meta!)
  expect(audit.manualReview).toBe(1)
  expect(audit.decidedByStaff).toEqual(expect.arrayContaining([{ studentId: promoteMe, decision: "PROMOTE" }, { studentId: holdMe, decision: "HELD_BACK" }]))
})

it("shows only the undecided student the next time", async () => {
  const res = await promote({ dryRun: true })
  expect(res.data.decisions.map((d: { studentId: string; decision: string }) => [d.studentId, d.decision])).toEqual([[undecided, "MANUAL_REVIEW"]])
})
