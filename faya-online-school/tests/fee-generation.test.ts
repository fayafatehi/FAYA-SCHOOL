import { splitMissingFees } from "@/lib/finance-extras"
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as generatePOST } from "@/app/api/v1/finance/fee-structures/generate/route"

jest.mock("next/headers", () => headersMock)

// Task 1: fee generation bills only the missing fees. The splitter must keep
// partially-covered students as targets (missing fees only) and skip only
// students already billed for every structure fee.

describe("splitMissingFees", () => {
  const structures = ["TUI", "TRA", "UNI"]
  const students = [{ studentId: "s1" }, { studentId: "s2" }, { studentId: "s3" }]

  it("targets everyone with nothing covered, missing fees in structure order", () => {
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, new Map())
    expect(skippedStudentIds).toEqual([])
    expect(targets).toEqual([
      { studentId: "s1", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s2", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("bills a partially-covered student for the missing fees only", () => {
    const covered = new Map([["s1", new Set(["TUI"])]])
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, covered)
    expect(skippedStudentIds).toEqual([])
    expect(targets).toEqual([
      { studentId: "s1", missingFeeTypeIds: ["TRA", "UNI"] },
      { studentId: "s2", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("skips only students covered for every structure fee", () => {
    const covered = new Map([
      ["s1", new Set(["TUI", "TRA", "UNI"])],
      ["s2", new Set(["TUI"])],
    ])
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, covered)
    expect(skippedStudentIds).toEqual(["s1"])
    expect(targets).toEqual([
      { studentId: "s2", missingFeeTypeIds: ["TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("keeps invoice fee types outside the structures irrelevant (the old any-of bug)", () => {
    // s2's invoice covers a fee type that is NOT in this grade's structures —
    // that must not skip them (the old code skipped on ANY overlap).
    const covered = new Map([["s2", new Set(["OLD"])], ["s1", new Set(["TUI", "TRA", "UNI"])]])
    const { targets, skippedStudentIds } = splitMissingFees(structures, students, covered)
    expect(skippedStudentIds).toEqual(["s1"])
    expect(targets).toEqual([
      { studentId: "s2", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
      { studentId: "s3", missingFeeTypeIds: ["TUI", "TRA", "UNI"] },
    ])
  })

  it("handles an empty structure list by skipping everyone", () => {
    const { targets, skippedStudentIds } = splitMissingFees([], students, new Map())
    expect(targets).toEqual([])
    expect(skippedStudentIds).toEqual(["s1", "s2", "s3"])
  })
})

// Review finding R4: three concurrent generations must bill each student
// once — the already-billed read happens in the SAME Serializable
// transaction as the writes, with retries on P2002/P2034.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

describe("fee generation against a real database", () => {
  let yearId: string
  let gradeId: string

  beforeAll(async () => {
    createTestDatabase()
    await db.school.create({ data: { id: "school", name: "Fee school", nameAr: "Fee school", code: "F" } })
    const year = await db.academicYear.create({
      // A window around TODAY, not a fixed year: the suite must exercise the
      // generation window whatever day it runs on (it caught the year-end
      // boundary bug on 2026-12-31, when the fixed 2026 year still matched).
      data: {
        id: "year",
        schoolId: "school",
        name: "Y",
        nameAr: "Y",
        startDate: new Date(Date.now() - 200 * 24 * 60 * 60_000),
        endDate: new Date(Date.now() + 200 * 24 * 60 * 60_000),
        isActive: true,
      },
    })
    yearId = year.id
    const grade = await db.gradeLevel.create({ data: { id: "grade", schoolId: "school", name: "G1", nameAr: "G1", level: 1 } })
    gradeId = grade.id
    const room = await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: yearId, gradeLevelId: gradeId, name: "1A", nameAr: "1A" } })
    const feeType = await db.feeType.create({ data: { schoolId: "school", code: "TUI", name: "Tuition", nameAr: "Tuition", amount: 1000 } })
    await db.feeStructure.create({ data: { schoolId: "school", academicYearId: yearId, gradeLevelId: gradeId, feeTypeId: feeType.id, amount: 1000 } })
    for (const tag of ["A", "B", "C"]) {
      const student = await db.student.create({
        data: { schoolId: "school", studentNo: `NO-${tag}`, fullName: `Student ${tag}`, gender: "MALE", dateOfBirth: DAY },
      })
      await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: yearId, status: "ACTIVE" } })
    }
    await signInAs("SCHOOL_ADMIN")
  })

  afterAll(async () => {
    await db.$disconnect()
    removeTestDatabase()
  })

  it("three requests at once give one invoice for each student", async () => {
    const results = await Promise.all([
      call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } }),
      call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } }),
      call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } }),
    ])
    // Every request answers cleanly (the losers either conflict or see the
    // winner's invoices and skip everyone), and exactly three invoices exist.
    for (const r of results) {
      expect(r.status).toBe(201)
    }
    const totalBilled = results.reduce((sum, r) => sum + (r.data?.billed?.length ?? 0), 0)
    expect(totalBilled).toBe(3)
    const invoices = await db.invoice.findMany({ include: { items: true } })
    expect(invoices).toHaveLength(3)
    const studentsByNo = new Map((await db.student.findMany({ where: { studentNo: { in: ["NO-A", "NO-B", "NO-C"] } } })).map((s) => [s.studentNo, s.id]))
    for (const tag of ["A", "B", "C"]) {
      const list = invoices.filter((i) => i.studentId === studentsByNo.get(`NO-${tag}`))
      expect(list).toHaveLength(1)
      expect(list[0].items).toHaveLength(1)
    }
    // The invoice numbers stay unique.
    expect(new Set(invoices.map((i) => i.invoiceNo)).size).toBe(3)

    // A second generation bills nothing and reports everyone skipped.
    const again = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } })
    expect(again.status).toBe(201)
    expect(again.data.invoices).toBe(0)
    expect(again.data.skipped).toHaveLength(3)
  })
})

