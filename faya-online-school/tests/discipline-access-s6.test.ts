/**
 * S6.6 — writing a discipline record follows the same access as reading one.
 *
 * Fault on safety/s5-money: POST students/[id]/discipline checks only
 * discipline:manage, so a teacher can write a record for a pupil of a class
 * they do not teach (and the family gets a notice). The GET of the same route
 * already goes through studentAccess.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, DAY, type TestSchool } from "./helpers/school"
import { POST as disciplinePOST } from "@/app/api/v1/students/[id]/discipline/route"
import { db } from "@/lib/prisma"

jest.setTimeout(240_000)

let s: TestSchool
let otherClassStudentId = ""

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
  const oneB = await db.student.create({
    data: { schoolId: s.schoolId, studentNo: "NO-1B", fullName: "Pupil 1B", fullNameAr: "Pupil 1B", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: s.otherClassId },
  })
  await db.enrollment.create({ data: { studentId: oneB.id, classRoomId: s.otherClassId, academicYearId: s.yearId } })
  otherClassStudentId = oneB.id
  await signInAs("TEACHER", s.teacherA.userId)
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("S6.6 — the same access as for reading", () => {
  it("a teacher of the class can still report an incident (normal work)", async () => {
    const res = await call(disciplinePOST, "/x", {
      method: "POST",
      params: { id: s.own.studentId },
      body: { date: "2026-12-01", severity: "MINOR", category: "LATE", description: "Late for the first lesson", parentNotified: false },
    })
    expect(["the teacher of the class writes", res.status]).toEqual(["the teacher of the class writes", 201])
  })

  it("a teacher of another class cannot write one", async () => {
    const res = await call(disciplinePOST, "/x", {
      method: "POST",
      params: { id: otherClassStudentId },
      body: { date: "2026-12-01", severity: "MINOR", category: "LATE", description: "Late for the first lesson", parentNotified: false },
    })
    expect(["the other class is refused", res.status]).toEqual(["the other class is refused", 403])
    const rows = await db.disciplineRecord.count({ where: { studentId: otherClassStudentId } })
    expect(["nothing was written", rows]).toEqual(["nothing was written", 0])
  })

  it("a teacher of another class cannot raise a family notice either", async () => {
    const before = await db.notification.count({ where: { userId: s.other.parentUserId } })
    await call(disciplinePOST, "/x", {
      method: "POST",
      params: { id: otherClassStudentId },
      body: { date: "2026-12-01", severity: "SEVERE", category: "FIGHTING", description: "Another refusal attempt", parentNotified: true },
    })
    const after = await db.notification.count({ where: { userId: s.other.parentUserId } })
    expect(["no notice went out", after]).toEqual(["no notice went out", before])
  })
})
