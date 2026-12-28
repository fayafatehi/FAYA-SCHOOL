/**
 * S5 — a click counts once: recording and confirming payments never book the
 * same money twice, and the total paid never passes the invoice.
 *
 * Faults on e3f76dc (all deterministic on the house test database, where
 * connection_limit=1 queues every query):
 *  - the confirm route checks the intent's state OUTSIDE the transaction and
 *    never re-reads the invoice inside it, so five confirmations of one
 *    request each hold the connection for their whole transaction, count a
 *    fresh receipt number and book the full amount again — five payments;
 *  - the same stale read lets two confirmations of two payment requests on
 *    ONE invoice book the balance twice — the booked money passes the invoice;
 *  - five payments recorded at the same moment on one invoice: on the real
 *    server the audit saw two full payments. On this single-connection SQLite
 *    the count-based receipt numbers collide and the first INSERT alone
 *    survives, so the same-moment POST run is kept here as the invariant for
 *    the fixed branch; the failing evidence for the double-booking fault is
 *    the two tests above, which use the same read-modify-write fault.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs, jsonRequest } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { DAY } from "./helpers/school"
import { db } from "@/lib/prisma"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { POST as confirmPOST } from "@/app/api/v1/online-payments/intents/[id]/confirm/route"

jest.setTimeout(180_000)

type Handler = (req: Request, ctx: { params: Promise<never> }) => Promise<Response>

/** Calls a handler the way tests/helpers/school.call does. */
async function call(handler: Handler, body?: unknown, params: Record<string, string> = {}) {
  const res = await handler(jsonRequest("/x", "POST", body), { params: Promise.resolve(params) as Promise<never> })
  const text = await res.text()
  return { status: res.status, text, data: text.startsWith("{") ? JSON.parse(text).data : undefined }
}

let schoolId = ""
let studentId = ""
let accountantId = ""

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Race school", nameAr: "Race school", code: "R" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "NO-RACE", fullName: "Race Child", fullNameAr: "Race Child", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  studentId = student.id
  await db.enrollment.create({ data: { studentId, classRoomId: room.id, academicYearId: year.id } })
  accountantId = await signInAs("ACCOUNTANT")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("S5d — five confirmations of one payment request give one payment", () => {
  it("confirms the intent once and refuses the other clicks with a clear answer", async () => {
    const invoice = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-RACE-1", subtotal: 100, total: 100, paid: 0, status: "ISSUED" } })
    const intent = await db.paymentIntent.create({
      data: { schoolId, invoiceId: invoice.id, amount: 100, method: "BANK_TRANSFER", reference: "TRF-RACE-1", status: "AWAITING_CONFIRMATION" },
    })

    const attempts = await Promise.all(
      Array.from({ length: 5 }, () => call(confirmPOST as unknown as Handler, undefined, { id: intent.id }))
    )
    const booked = await db.payment.count({ where: { invoiceId: invoice.id } })
    const settled = await db.paymentIntent.findUnique({ where: { id: intent.id } })
    const row = await db.invoice.findUnique({ where: { id: invoice.id } })
    const bookedTotal = (await db.payment.findMany({ where: { invoiceId: invoice.id } })).reduce((s, p) => s + p.amount, 0)

    expect(["exactly one payment from the confirmations", booked]).toEqual(["exactly one payment from the confirmations", 1])
    expect(["the money booked never passes the invoice", bookedTotal]).toEqual(["the money booked never passes the invoice", 100])
    expect(["the intent is COMPLETED", settled?.status]).toEqual(["the intent is COMPLETED", "COMPLETED"])
    expect(["the invoice carries what was paid", row?.paid]).toEqual(["the invoice carries what was paid", 100])

    const created = attempts.filter((r) => r.status === 201)
    expect(["one 201 answer", created.length]).toEqual(["one 201 answer", 1])
    for (const r of attempts.filter((r) => r.status !== 201)) {
      expect(["a refusal is not a crash", r.status >= 400 && r.status < 500]).toEqual(["a refusal is not a crash", true])
    }
  })
})

describe("S5d — two payment requests on one invoice cannot both book the balance", () => {
  it("never books more money than the invoice's total", async () => {
    const invoice = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-RACE-2", subtotal: 100, total: 100, paid: 0, status: "ISSUED" } })
    const intentA = await db.paymentIntent.create({
      data: { schoolId, invoiceId: invoice.id, amount: 100, method: "BANK_TRANSFER", reference: "TRF-RACE-2A", status: "AWAITING_CONFIRMATION" },
    })
    const intentB = await db.paymentIntent.create({
      data: { schoolId, invoiceId: invoice.id, amount: 100, method: "BANK_TRANSFER", reference: "TRF-RACE-2B", status: "AWAITING_CONFIRMATION" },
    })

    const attempts = await Promise.all([
      call(confirmPOST as unknown as Handler, undefined, { id: intentA.id }),
      call(confirmPOST as unknown as Handler, undefined, { id: intentB.id }),
    ])
    const payments = await db.payment.findMany({ where: { invoiceId: invoice.id } })
    const bookedTotal = payments.reduce((s, p) => s + p.amount, 0)
    const row = await db.invoice.findUnique({ where: { id: invoice.id } })

    expect(["the money booked never passes the invoice", bookedTotal]).toEqual(["the money booked never passes the invoice", 100])
    expect(["the invoice carries what was paid", row?.paid]).toEqual(["the invoice carries what was paid", 100])
    const created = attempts.filter((r) => r.status === 201)
    expect(["one 201 answer", created.length]).toEqual(["one 201 answer", 1])
    for (const r of attempts.filter((r) => r.status !== 201)) {
      expect(["a refusal is not a crash", r.status >= 400 && r.status < 500]).toEqual(["a refusal is not a crash", true])
    }
  })
})

describe("S5d — five payments recorded at the same moment give one payment", () => {
  it("books the balance once and refuses the other clicks", async () => {
    const invoice = await db.invoice.create({ data: { schoolId, studentId, invoiceNo: "INV-RACE-3", subtotal: 100, total: 100, paid: 0, status: "ISSUED" } })

    const attempts = await Promise.all(
      Array.from({ length: 5 }, () => call(financePOST as unknown as Handler, { invoiceId: invoice.id, amount: 100, method: "CASH" }))
    )
    const booked = await db.payment.count({ where: { invoiceId: invoice.id } })
    const payments = await db.payment.findMany({ where: { invoiceId: invoice.id } })
    const bookedTotal = payments.reduce((s, p) => s + p.amount, 0)
    const row = await db.invoice.findUnique({ where: { id: invoice.id } })

    expect(["exactly one payment booked", booked]).toEqual(["exactly one payment booked", 1])
    expect(["the money booked never passes the invoice", bookedTotal]).toEqual(["the money booked never passes the invoice", 100])
    expect(["the invoice carries what was paid", row?.paid]).toEqual(["the invoice carries what was paid", 100])

    const created = attempts.filter((r) => r.status === 201)
    expect(["one 201 answer", created.length]).toEqual(["one 201 answer", 1])
    for (const r of attempts.filter((r) => r.status !== 201)) {
      expect(["a refusal is not a crash", r.status >= 400 && r.status < 500]).toEqual(["a refusal is not a crash", true])
    }
  })
})

void schoolId
void studentId
void accountantId
