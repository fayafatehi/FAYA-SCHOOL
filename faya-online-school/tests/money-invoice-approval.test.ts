/**
 * S5 — the decision route for waiting (DRAFT) invoices:
 * PATCH /api/v1/finance/invoices/[id].
 *
 * The route is NEW (it did not exist on e3f76dc), so this file cannot run
 * there; the e3f76dc fault behind it — "an accountant's discounted invoice is
 * ISSUED at once, without anybody's approval, without a reason" — is carried
 * by tests/money-approval.test.ts, which fails on e3f76dc exactly on that
 * fault. Here are the rules of the decision itself: finance:approve only, the
 * maker cannot decide, approve → ISSUED, reject → CANCELLED, who and when is
 * stored, the limit is checked again, and only one decision lands.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, DAY } from "./helpers/school"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { PATCH as invoicePATCH } from "@/app/api/v1/finance/invoices/[id]/route"
import { db } from "@/lib/prisma"

jest.setTimeout(180_000)

let schoolId = ""
let studentId = ""
let accountantId = ""
let adminAId = ""
let adminBId = ""

async function makeDraft(invoiceNo: string) {
  // The accountant makes a discounted draft through the real route.
  const made = await call(financePOST, "/x?kind=invoice", {
    method: "POST",
    body: {
      studentId,
      discount: 20,
      discountReason: `Why ${invoiceNo}`,
      items: [{ description: "Term fee", quantity: 1, unitAmount: 100 }],
    },
  })
  expect(made.status).toBe(201)
  return (made.data as { id: string }).id
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Decide school", nameAr: "Decide school", code: "D" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "NO-D", fullName: "Decide Child", fullNameAr: "Decide Child", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  studentId = student.id
  await db.enrollment.create({ data: { studentId, classRoomId: room.id, academicYearId: year.id } })
  accountantId = await signInAs("ACCOUNTANT")
  adminAId = await signInAs("SCHOOL_ADMIN")
  adminBId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("S5c — the decision on a waiting invoice", () => {
  it("the accountant (no finance:approve) is refused", async () => {
    await signInAs("ACCOUNTANT", accountantId)
    const id = await makeDraft("INV-D-1")
    const res = await call(invoicePATCH, "/x", { method: "PATCH", params: { id }, body: { action: "APPROVE" } })
    expect(["the accountant cannot decide", res.status]).toEqual(["the accountant cannot decide", 403])
  })

  it("the person who made the invoice cannot decide it — a school administrator included", async () => {
    await signInAs("SCHOOL_ADMIN", adminAId)
    const id = await makeDraft("INV-D-2")
    const res = await call(invoicePATCH, "/x", { method: "PATCH", params: { id }, body: { action: "APPROVE" } })
    expect(["the maker cannot approve their own invoice", res.status]).toEqual(["the maker cannot approve their own invoice", 403])
    const rejected = await call(invoicePATCH, "/x", { method: "PATCH", params: { id }, body: { action: "REJECT" } })
    expect(["the maker cannot reject their own invoice either", rejected.status]).toEqual(["the maker cannot reject their own invoice either", 403])
  })

  it("another approver approves — the invoice becomes ISSUED, with who and when stored", async () => {
    await signInAs("SCHOOL_ADMIN", adminAId)
    const id = await makeDraft("INV-D-3")
    await signInAs("SCHOOL_ADMIN", adminBId)
    const res = await call(invoicePATCH, "/x", { method: "PATCH", params: { id }, body: { action: "APPROVE" } })
    expect(["another approver approves", res.status]).toEqual(["another approver approves", 200])
    const row = await db.invoice.findUnique({ where: { id } })
    expect(["now ISSUED", row?.status]).toEqual(["now ISSUED", "ISSUED"])
    expect(["the decider is stored", row?.decidedById]).toEqual(["the decider is stored", adminBId])
    expect(["the decision time is stored", row?.decidedAt instanceof Date]).toEqual(["the decision time is stored", true])
  })

  it("a reject turns the waiting invoice into CANCELLED", async () => {
    await signInAs("SCHOOL_ADMIN", adminAId)
    const id = await makeDraft("INV-D-4")
    await signInAs("SCHOOL_ADMIN", adminBId)
    const res = await call(invoicePATCH, "/x", { method: "PATCH", params: { id }, body: { action: "REJECT" } })
    expect(["the reject went through", res.status]).toEqual(["the reject went through", 200])
    const row = await db.invoice.findUnique({ where: { id } })
    expect(["now CANCELLED", row?.status]).toEqual(["now CANCELLED", "CANCELLED"])
  })

  it("an invoice that is not waiting cannot be decided", async () => {
    await signInAs("SCHOOL_ADMIN", adminBId)
    const issued = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-D-5", subtotal: 50, total: 50, status: "ISSUED" } })
    const res = await call(invoicePATCH, "/x", { method: "PATCH", params: { id: issued.id }, body: { action: "APPROVE" } })
    expect(["only a waiting invoice can be decided", res.status]).toEqual(["only a waiting invoice can be decided", 409])
  })

  it("the limit is checked again at the approval — a discount over the lines is refused", async () => {
    await signInAs("SCHOOL_ADMIN", adminBId)
    // The row is planted directly to simulate old or tampered data.
    const bad = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-D-6", subtotal: 50, discount: 60, total: 0, status: "DRAFT", createdById: adminAId } })
    const res = await call(invoicePATCH, "/x", { method: "PATCH", params: { id: bad.id }, body: { action: "APPROVE" } })
    expect(["a discount over the lines never approves", res.status]).toEqual(["a discount over the lines never approves", 422])
    const row = await db.invoice.findUnique({ where: { id: bad.id } })
    expect(["it still waits", row?.status]).toEqual(["it still waits", "DRAFT"])
  })
})
