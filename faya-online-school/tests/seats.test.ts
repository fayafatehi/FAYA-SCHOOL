/**
 * T2 — seat limits and the waiting list. ONE function puts a child into a
 * class; a full class answers 409 CLASS_FULL with capacity and taken unless
 * somebody with classes:manage forces overCapacity; two people taking the
 * last seat at the same moment cannot both get it; the promotion counts the
 * whole plan first and refuses to overfill; approving against seats that
 * approved applications already hold answers 409 GRADE_FULL; WAITING is a
 * real status with waitingSince and its allowed moves.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as studentsPOST } from "@/app/api/v1/students/route"
import { GET as admissionsGET } from "@/app/api/v1/admissions/route"
import { PATCH as admissionsPATCH } from "@/app/api/v1/admissions/[id]/route"
import { POST as promotePOST } from "@/app/api/v1/students/promote/route"
import { PATCH as statusPOST } from "@/app/api/v1/students/[id]/status/route"
import { PUT as studentsPUT } from "@/app/api/v1/students/[id]/route"
import { POST as classesPOST } from "@/app/api/v1/classes/route"
import { buildStudentBody } from "@/components/app/students-client"
import { canTransition } from "@/lib/admissions-state"
import { putChildInClass } from "@/lib/class-seats"

jest.setTimeout(240_000)

let schoolId = ""
let yearId = ""
let gradeId = ""
let fullClassId = "" // capacity 1, one ACTIVE child inside
let adminId = ""
let accountantId = ""

async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Seat school", nameAr: "Seat school", code: "ST" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y1", nameAr: "Y1", startDate: DAY, endDate: DAY, isActive: true } })
  yearId = year.id
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  gradeId = grade.id
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "1A", nameAr: "1A", capacity: 1 } })
  fullClassId = room.id
  const child = await signInAs("STUDENT")
  const student = await db.student.create({ data: { schoolId, userId: child, studentNo: "FAYA-STU-0001", ...(() => ({ fullName: "Seat Child", fullNameAr: null, searchName: "seat child" }))(), gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: yearId, status: "ACTIVE" } })

  adminId = await signInAs("SCHOOL_ADMIN")
  accountantId = await signInAs("ACCOUNTANT")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("T2 — the seat rules", () => {
  it("a full class refuses a second child with 409 CLASS_FULL and the numbers", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const res = await call(studentsPOST, "/x", {
      method: "POST",
      body: buildStudentBody({ fullName: "Second Child", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "FEMALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: fullClassId }),
    })
    expect(res.status).toBe(409)
    expect(res.error?.code).toBe("CLASS_FULL")
    expect((res.error?.details as { capacity?: number; taken?: number })).toEqual({ capacity: 1, taken: 1 })
  })

  it("an accountant without classes:manage cannot pass overCapacity; an admin can", async () => {
    await sign("ACCOUNTANT", accountantId)
    const refused = await call(studentsPOST, "/x", {
      method: "POST",
      body: { ...buildStudentBody({ fullName: "Over Child", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "FEMALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: fullClassId, guardianName: "", guardianPhone: "" }), overCapacity: true },
    })
    // An accountant holds students:create? No — use the ADMIN for creation
    // and prove the ACCOUNTANT's refusal on the admissions side below. Here
    // the accountant cannot even create: expect 403.
    expect([403, 409]).toContain(refused.status)

    await sign("SCHOOL_ADMIN", adminId)
    const allowed = await call(studentsPOST, "/x", {
      method: "POST",
      body: { ...buildStudentBody({ fullName: "Over Child", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "FEMALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: fullClassId, guardianName: "", guardianPhone: "" }), overCapacity: true },
    })
    expect(allowed.status).toBe(201)
    const taken = await db.enrollment.count({ where: { classRoomId: fullClassId, status: "ACTIVE" } })
    expect(taken).toBe(2)
  })

  it("two people take the last seat at the same moment: one gets it", async () => {
    // A fresh class with ONE free seat (capacity 2, one child inside).
    const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "1B", nameAr: "1B", capacity: 2 } })
    const existing = await db.student.create({ data: { schoolId, studentNo: "FAYA-STU-8002", fullName: "Inside Child", searchName: "inside child", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
    await db.enrollment.create({ data: { studentId: existing.id, classRoomId: room.id, academicYearId: yearId, status: "ACTIVE" } })

    await sign("SCHOOL_ADMIN", adminId)
    const attempts = await Promise.all([
      call(studentsPOST, "/x", { method: "POST", body: buildStudentBody({ fullName: "Racer One", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "MALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: room.id }) }),
      call(studentsPOST, "/x", { method: "POST", body: buildStudentBody({ fullName: "Racer Two", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "FEMALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: room.id }) }),
    ])
    const created = attempts.filter((r) => r.status === 201)
    expect(created).toHaveLength(1)
    for (const r of attempts.filter((x) => x.status !== 201)) {
      expect(r.error?.code).toBe("CLASS_FULL")
    }
    const inside = await db.enrollment.count({ where: { classRoomId: room.id, status: "ACTIVE" } })
    expect(inside).toBe(2)
  })

  it("a withdrawn child frees a seat; coming back takes it again (or answers CLASS_FULL when taken)", async () => {
    // A fresh class of two with ONE child inside: withdrawing frees a seat.
    const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "1C", nameAr: "1C", capacity: 2 } })
    const child = await db.student.create({ data: { schoolId, studentNo: "FAYA-STU-8103", fullName: "Withdraw Child", searchName: "withdraw child", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
    await db.enrollment.create({ data: { studentId: child.id, classRoomId: room.id, academicYearId: yearId, status: "ACTIVE" } })
    await sign("SCHOOL_ADMIN", adminId)
    // Leave: the seat frees (the class pointer is cleared with it).
    await call(statusPOST, "/x", { method: "PATCH", params: { id: child.id }, body: { status: "WITHDRAWN", leavingReason: "Moved away" } })
    expect(await db.enrollment.count({ where: { classRoomId: room.id, status: "ACTIVE" } })).toBe(0)
    // The child comes back through the edit form: the placement goes through
    // the one function and takes the freed seat.
    const back = await call(studentsPUT, "/x", { method: "PUT", params: { id: child.id }, body: buildStudentBody({ fullName: "Inside Child", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "FEMALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: room.id }) })
    expect(back.status).toBe(200)
    expect(await db.enrollment.count({ where: { classRoomId: room.id, status: "ACTIVE" } })).toBe(1)
    // One seat is still free: a second child takes it, and a third answers CLASS_FULL.
    const second = await call(studentsPOST, "/x", { method: "POST", body: buildStudentBody({ fullName: "Second Child", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "MALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: room.id }) })
    expect(second.status).toBe(201)
    const third = await call(studentsPOST, "/x", { method: "POST", body: buildStudentBody({ fullName: "Third Child", fullNameAr: "", firstNameAr: "", fatherNameAr: "", grandfatherNameAr: "", familyNameAr: "", gender: "MALE", dateOfBirth: "2015-05-04", nationality: "", address: "", status: "ACTIVE", classRoomId: room.id }) })
    expect(third.status).toBe(409)
    expect(await db.enrollment.count({ where: { classRoomId: room.id, status: "ACTIVE" } })).toBe(2)
  })

  it("the waiting list: allowed moves and waitingSince", async () => {
    expect(canTransition("UNDER_REVIEW", "WAITING")).toBe(true)
    expect(canTransition("INTERVIEW", "WAITING")).toBe(true)
    expect(canTransition("APPROVED", "WAITING")).toBe(true)
    expect(canTransition("WAITING", "APPROVED")).toBe(true)
    expect(canTransition("WAITING", "REJECTED")).toBe(true)
    expect(canTransition("WAITING", "ENROLLED")).toBe(false)
    expect(canTransition("NEW", "WAITING")).toBe(false)
  })

  it("approving against seats that approved applications already hold: 409 GRADE_FULL", async () => {
    // The grade has capacity 1 (class 1A) — already over. Any approval
    // without overCapacity answers GRADE_FULL with the seat math.
    const app = await db.admissionApplication.create({
      data: { schoolId, applicationNo: "FAYA-ADM-9001", ...(() => ({ fullName: "Grade Full Child", searchName: "grade full child" }))(), gender: "MALE", dateOfBirth: DAY, targetGradeLevelId: gradeId, parentName: "Parent", parentPhone: "+967700000099", status: "UNDER_REVIEW" },
    })
    // An ADMISSION OFFICER holds admissions:manage but never classes:manage —
    // the refusal carries canOverCapacity: false.
    const officerId = await signInAs("ADMISSION_OFFICER")
    await sign("ADMISSION_OFFICER", officerId)
    const refused = await call(admissionsPATCH, "/x", { method: "PATCH", params: { id: app.id }, body: { status: "APPROVED" } })
    expect(refused.status).toBe(409)
    expect(refused.error?.code).toBe("GRADE_FULL")
    expect(refused.error?.details).toEqual(expect.objectContaining({ free: 0, canOverCapacity: false }))
    // The accountant cannot decide applications at all.
    await sign("ACCOUNTANT", accountantId)
    const accountant = await call(admissionsPATCH, "/x", { method: "PATCH", params: { id: app.id }, body: { status: "APPROVED" } })
    expect(accountant.status).toBe(403)

    // The same refusal for somebody with classes:manage, until the screen's
    // overCapacity flag rides along.
    await sign("SCHOOL_ADMIN", adminId)
    const noFlag = await call(admissionsPATCH, "/x", { method: "PATCH", params: { id: app.id }, body: { status: "APPROVED" } })
    expect(noFlag.status).toBe(409)
    const withFlag = await call(admissionsPATCH, "/x", { method: "PATCH", params: { id: app.id }, body: { status: "APPROVED", overCapacity: true } })
    expect(withFlag.status).toBe(200)

    // WAITING carries waitingSince; moving out clears it.
    const waiting = await db.admissionApplication.create({
      data: { schoolId, applicationNo: "FAYA-ADM-9002", fullName: "Waiting Child", searchName: "waiting child", gender: "FEMALE", dateOfBirth: DAY, targetGradeLevelId: gradeId, parentName: "Parent", parentPhone: "+967700000098", status: "UNDER_REVIEW" },
    })
    await sign("SCHOOL_ADMIN", adminId)
    const toWaiting = await call(admissionsPATCH, "/x", { method: "PATCH", params: { id: waiting.id }, body: { status: "WAITING" } })
    expect(toWaiting.status).toBe(200)
    const row = await db.admissionApplication.findUniqueOrThrow({ where: { id: waiting.id } })
    expect(row.waitingSince).not.toBeNull()
    await call(admissionsPATCH, "/x", { method: "PATCH", params: { id: waiting.id }, body: { status: "REJECTED" } })
    expect((await db.admissionApplication.findUniqueOrThrow({ where: { id: waiting.id } })).waitingSince).toBeNull()
  })

  it("the admissions list carries the per-grade free seats and the waiting counts", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const res = await call(admissionsGET, "/x")
    expect(res.status).toBe(200)
    const seats = res.data.gradeSeats.find((g: { gradeLevelId: string }) => g.gradeLevelId === gradeId)
    // The tests filled the grade's classes above: capacity 5 (1+2+2), 6
    // enrolments, 0 free.
    expect(seats).toEqual(expect.objectContaining({ capacity: 5, enrolled: 6, free: 0, waiting: 0 }))
  })

  it("two classes with the same grade, section and year answer 409 DUPLICATE", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const made = await call(classesPOST, "/x", { method: "POST", body: { gradeLevelId: gradeId, section: "Z", capacity: 20 } })
    expect(made.status).toBe(201)
    const again = await call(classesPOST, "/x", { method: "POST", body: { gradeLevelId: gradeId, section: "Z", capacity: 20 } })
    expect(again.status).toBe(409)
    expect(again.error?.code).toBe("DUPLICATE")
  })
})

describe("T2 — promotion counts the whole plan", () => {
  it("promotion into a class one seat too small promotes nothing and answers CLASS_FULL", async () => {
    const year2 = await db.academicYear.create({ data: { schoolId, name: "Y2", nameAr: "Y2", startDate: DAY, endDate: DAY, isActive: false } })
    const grade2 = await db.gradeLevel.create({ data: { schoolId, name: "G2", nameAr: "G2", level: 2 } })
    const tiny = await db.classRoom.create({ data: { schoolId, academicYearId: year2.id, gradeLevelId: grade2.id, name: "2A", nameAr: "2A", capacity: 1 } })
    const room2b = await db.classRoom.create({ data: { schoolId, academicYearId: year2.id, gradeLevelId: grade2.id, name: "2B", nameAr: "2B", capacity: 10 } })
    // Two children ready to promote into the tiny class (staff decides with
    // no attendance data).
    const promoIds: string[] = []
    for (const [i, name] of ["Promo One", "Promo Two"].entries()) {
      const child = await signInAs("STUDENT")
      const st = await db.student.create({ data: { schoolId, userId: child, studentNo: `FAYA-STU-9${i}0`, fullName: name, searchName: name.toLowerCase(), gender: "MALE", dateOfBirth: DAY, currentClassRoomId: fullClassId } })
      await db.enrollment.create({ data: { studentId: st.id, classRoomId: fullClassId, academicYearId: yearId, status: "ACTIVE" } })
      promoIds.push(st.id)
      void room2b
    }
    await sign("SCHOOL_ADMIN", adminId)
    const reviews = promoIds.map((studentId) => ({ studentId, decision: "PROMOTE" }))
    const dry = await call(promotePOST, "/x", { method: "POST", body: { sourceYearId: yearId, targetYearId: year2.id, mappings: [{ fromClassId: fullClassId, toClassId: tiny.id }], dryRun: true, reviews } })
    expect(dry.status).toBe(200)
    expect(dry.data.seatPlan).toEqual([expect.objectContaining({ capacity: 1, coming: 2 })])
    const real = await call(promotePOST, "/x", { method: "POST", body: { sourceYearId: yearId, targetYearId: year2.id, mappings: [{ fromClassId: fullClassId, toClassId: tiny.id }], dryRun: false, reviews } })
    expect(real.status).toBe(409)
    expect(real.error?.code).toBe("CLASS_FULL")
    // Nothing moved.
    const moved = await db.enrollment.count({ where: { classRoomId: tiny.id, status: "ACTIVE" } })
    expect(moved).toBe(0)
  })
})
