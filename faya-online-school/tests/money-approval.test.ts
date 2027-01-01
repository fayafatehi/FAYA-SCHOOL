/**
 * S5 — nobody moves money alone. The approval rules for refunds and
 * discounted invoices, against the real route files.
 *
 * Faults on e3f76dc:
 *  - an accountant asks for a refund, approves it and marks it paid (the same
 *    person decides; a super administrator who asked decides too);
 *  - two refunds of the full amount on one payment are both approved;
 *  - the same person grants a 90 % discount alone, at once and without a
 *    reason, even more than the invoice lines;
 *  - a DRAFT invoice takes a payment and a payment request, and a family
 *    sees it.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, DAY } from "./helpers/school"
import { POST as refundsPOST } from "@/app/api/v1/finance/refunds/route"
import { PATCH as refundPATCH } from "@/app/api/v1/finance/refunds/[id]/route"
import { POST as financePOST, GET as financeGET } from "@/app/api/v1/finance/route"
import { POST as intentsPOST } from "@/app/api/v1/online-payments/intents/route"
import { GET as portalFeesGET } from "@/app/api/v1/portal/fees/route"
import { GET as statementsGET } from "@/app/api/v1/finance/statements/route"
import { db } from "@/lib/prisma"

jest.setTimeout(180_000)

let schoolId = ""
let studentId = ""
let parentUserId = ""
let invoiceId = "" // total 100, paid 40 — the family's own child
let paymentId = "" // amount 40 on that invoice
let accountantId = ""
let superId = ""
let adminId = ""

/** Re-signs the SAME user so the session cookie points at them again. */
async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Money school", nameAr: "Money school", code: "M" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const studentUserId = await signInAs("STUDENT")
  parentUserId = await signInAs("PARENT")
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "NO-M", fullName: "Money Child", fullNameAr: "Money Child", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  studentId = student.id
  await db.enrollment.create({ data: { studentId, classRoomId: room.id, academicYearId: year.id } })
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Money Parent", phone: "+967-M", email: "money@test.local" } })
  await db.studentGuardian.create({ data: { studentId, guardianId: guardian.id, isPrimary: true } })

  const invoice = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-M-1", subtotal: 100, total: 100, paid: 40, status: "ISSUED" } })
  invoiceId = invoice.id
  const payment = await db.payment.create({ data: { invoiceId, receiptNo: "RCP-M-1", amount: 40 } })
  paymentId = payment.id

  accountantId = await signInAs("ACCOUNTANT")
  superId = await signInAs("SUPER_ADMIN")
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("S5b — the person who asked for a refund cannot decide it", () => {
  it("an accountant who asked is refused at the approval", async () => {
    await sign("ACCOUNTANT", accountantId)
    const made = await call(refundsPOST, "/x", { method: "POST", body: { paymentId, amount: 5, reason: "Wrong fee collected" } })
    expect(["the refund was created", made.status]).toEqual(["the refund was created", 201])
    const refundId = (made.data as { id: string }).id

    const decided = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refundId }, body: { status: "APPROVED" } })
    expect(["the same accountant cannot approve", decided.status]).toEqual(["the same accountant cannot approve", 403])
    const row = await db.refund.findUnique({ where: { id: refundId } })
    expect(["still pending", row?.status]).toEqual(["still pending", "PENDING"])

    const rejected = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refundId }, body: { status: "REJECTED" } })
    expect(["the same accountant cannot reject either", rejected.status]).toEqual(["the same accountant cannot reject either", 403])
  })

  it("a super administrator who asked is refused too, and cannot decide their own refund", async () => {
    await sign("SUPER_ADMIN", superId)
    const made = await call(refundsPOST, "/x", { method: "POST", body: { paymentId, amount: 5, reason: "Duplicate payment" } })
    expect(["the refund was created", made.status]).toEqual(["the refund was created", 201])
    const refundId = (made.data as { id: string }).id

    const decided = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refundId }, body: { status: "APPROVED" } })
    expect(["the super administrator who asked cannot approve", decided.status]).toEqual(["the super administrator who asked cannot approve", 403])
  })

  it("another approver decides, and the accountant can still mark it paid (normal work continues)", async () => {
    await sign("ACCOUNTANT", accountantId)
    const made = await call(refundsPOST, "/x", { method: "POST", body: { paymentId, amount: 5, reason: "Family overpaid" } })
    const refundId = (made.data as { id: string }).id

    await sign("SCHOOL_ADMIN", adminId)
    const approved = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refundId }, body: { status: "APPROVED" } })
    expect(["a different approver approves", approved.status]).toEqual(["a different approver approves", 200])

    await sign("ACCOUNTANT", accountantId)
    const paid = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refundId }, body: { status: "PAID", method: "CASH" } })
    expect(["the accountant marks an approved refund as paid", paid.status]).toEqual(["the accountant marks an approved refund as paid", 200])
  })
})

describe("S5b — two refunds together above the payment cannot both be approved", () => {
  it("the second approval is refused inside the same transaction", async () => {
    await sign("ACCOUNTANT", accountantId)
    const first = await call(refundsPOST, "/x", { method: "POST", body: { paymentId, amount: 25, reason: "Partial refund one" } })
    const second = await call(refundsPOST, "/x", { method: "POST", body: { paymentId, amount: 25, reason: "Partial refund two" } })
    expect(["both refunds were created as requests", [first.status, second.status]]).toEqual(["both refunds were created as requests", [201, 201]])
    const firstId = (first.data as { id: string }).id
    const secondId = (second.data as { id: string }).id

    await sign("SCHOOL_ADMIN", adminId)
    const okFirst = await call(refundPATCH, "/x", { method: "PATCH", params: { id: firstId }, body: { status: "APPROVED" } })
    expect(["the first approval fits the payment", okFirst.status]).toEqual(["the first approval fits the payment", 200])

    const deniedSecond = await call(refundPATCH, "/x", { method: "PATCH", params: { id: secondId }, body: { status: "APPROVED" } })
    expect(["the second approval would pass the payment's amount", deniedSecond.status]).toEqual(["the second approval would pass the payment's amount", 422])
    const row = await db.refund.findUnique({ where: { id: secondId } })
    expect(["the second refund stays pending", row?.status]).toEqual(["the second refund stays pending", "PENDING"])
  })
})

describe("S5c — nobody grants a discount alone", () => {
  it("a discounted invoice is not ISSUED at once — it waits for another person's approval", async () => {
    await sign("ACCOUNTANT", accountantId)
    const made = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: {
        studentId,
        discount: 90,
        discountReason: "Sibling of a scholarship holder",
        items: [{ description: "Term fee", quantity: 1, unitAmount: 100 }],
      },
    })
    expect(["the discounted invoice was created", made.status]).toEqual(["the discounted invoice was created", 201])
    const row = await db.invoice.findUnique({ where: { id: (made.data as { id: string }).id } })
    expect(["it waits as DRAFT", row?.status]).toEqual(["it waits as DRAFT", "DRAFT"])
    expect(["the reason is stored", row?.discountReason]).toEqual(["the reason is stored", "Sibling of a scholarship holder"])
  })

  it("a discount without a reason is refused", async () => {
    await sign("ACCOUNTANT", accountantId)
    const made = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: { studentId, discount: 10, items: [{ description: "Term fee", quantity: 1, unitAmount: 100 }] },
    })
    expect(["no reason, no discount", made.status]).toEqual(["no reason, no discount", 422])
  })

  it("a discount can never be more than the sum of the lines", async () => {
    await sign("ACCOUNTANT", accountantId)
    const made = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: {
        studentId,
        discount: 120,
        discountReason: "Too much",
        items: [{ description: "Term fee", quantity: 1, unitAmount: 100 }],
      },
    })
    expect(["discount above the lines is refused", made.status]).toEqual(["discount above the lines is refused", 422])
  })

  it("an invoice without a discount is issued at once, as today", async () => {
    await sign("ACCOUNTANT", accountantId)
    const made = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: { studentId, items: [{ description: "Bus fee", quantity: 1, unitAmount: 60 }] },
    })
    expect(["the plain invoice was created", made.status]).toEqual(["the plain invoice was created", 201])
    const row = await db.invoice.findUnique({ where: { id: (made.data as { id: string }).id } })
    expect(["and it is ISSUED at once", row?.status]).toEqual(["and it is ISSUED at once", "ISSUED"])
  })
})

describe("S5c — a DRAFT cannot be paid, takes no payment request and is not shown to the family", () => {
  it("recording a payment on a DRAFT is refused", async () => {
    await sign("ACCOUNTANT", accountantId)
    const draft = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-M-DRAFT", subtotal: 80, total: 80, paid: 0, status: "DRAFT" } })
    const made = await call(financePOST, "/x", { method: "POST", body: { invoiceId: draft.id, amount: 80, method: "CASH" } })
    expect(["a DRAFT takes no payment", made.status]).toEqual(["a DRAFT takes no payment", 409])
    const booked = await db.payment.count({ where: { invoiceId: draft.id } })
    expect(["nothing was booked", booked]).toEqual(["nothing was booked", 0])
  })

  it("a payment request on a DRAFT is refused", async () => {
    await sign("PARENT", parentUserId)
    // Its own fresh DRAFT — the previous test's fault may have settled the
    // other one on the old code, which would hide the fault here.
    const draft = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-M-DRAFT-2", subtotal: 80, total: 80, paid: 0, status: "DRAFT" } })
    const made = await call(intentsPOST, "/x", {
      method: "POST",
      body: { invoiceId: draft.id, amount: 10, method: "BANK_TRANSFER", reference: "TRF-M-1" },
    })
    expect(["a DRAFT takes no payment request", made.status]).toEqual(["a DRAFT takes no payment request", 409])
  })

  it("the family sees no DRAFT invoice in the finance list, the portal fees and the statement", async () => {
    await sign("PARENT", parentUserId)

    const list = await call(financeGET, "/x?kind=invoices&pageSize=100")
    expect(["the DRAFT invoice is not in the family's finance list", list.text.includes("INV-M-DRAFT")]).toEqual(["the DRAFT invoice is not in the family's finance list", false])

    const fees = await call(portalFeesGET, "/x")
    expect(["the DRAFT invoice is not in portal/fees", fees.text.includes("INV-M-DRAFT")]).toEqual(["the DRAFT invoice is not in portal/fees", false])

    const statement = await call(statementsGET, `/x?studentId=${studentId}`)
    expect(["the DRAFT invoice is not in the family's statement", statement.text.includes("INV-M-DRAFT")]).toEqual(["the DRAFT invoice is not in the family's statement", false])
    const totals = statement.data as { totals: { outstanding: number } }
    // INV-M-1 (100-40, +5 a refund that was marked paid in an earlier test
    // makes the family owe it again — the M3 rule) + the plain bus invoice
    // (60) — the DRAFT (80) is out.
    expect(["the DRAFT total is in no total of what is owed", totals.totals.outstanding]).toEqual(["the DRAFT total is in no total of what is owed", 125])
  })
})

void invoiceId
void paymentId
