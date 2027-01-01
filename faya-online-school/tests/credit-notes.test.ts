/**
 * M3 — credit notes: a wrong invoice comes back. finance:manage asks,
 * somebody else with finance:approve decides (never the asker, never the
 * accountant), all APPROVED credit notes never pass the invoice's total, a
 * refund marked as paid makes the family owe again (unless a credit note
 * took it off), an invoice that becomes CANCELLED or PAID closes its
 * family's waiting payment requests, a fully credited invoice no longer
 * counts as billed, and EVERY surface reads the same owed amount from the
 * one rule in src/lib/invoice-money.ts.
 *
 * Faults on main: a wrong invoice could never be taken back; an invoice of
 * 1000 paid 1000 with 500 given back still said PAID with 1000 paid, and the
 * finance summary and the admin home page counted the 500 as income.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { GET as financeGET } from "@/app/api/v1/finance/route"
import { POST as refundsPOST } from "@/app/api/v1/finance/refunds/route"
import { PATCH as refundPATCH } from "@/app/api/v1/finance/refunds/[id]/route"
import { POST as notesPOST } from "@/app/api/v1/finance/credit-notes/route"
import { GET as notesGET } from "@/app/api/v1/finance/credit-notes/route"
import { PATCH as notePATCH } from "@/app/api/v1/finance/credit-notes/[id]/route"
import { GET as statementsGET } from "@/app/api/v1/finance/statements/route"
import { POST as generatePOST } from "@/app/api/v1/finance/fee-structures/generate/route"

jest.setTimeout(240_000)

let schoolId = ""
let gradeId = ""
let yearId = ""
let adminId = ""
let admin2Id = ""
let accountantId = ""
let parentUserId = ""
let studentId = ""
let studentBId = ""

/** Re-signs the SAME user so the session cookie points at them again. */
async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

async function makeInvoice(no: string, total: number, opts: { studentId?: string; tuition?: boolean } = {}) {
  return db.invoice.create({
    data: {
      schoolId,
      studentId: opts.studentId ?? studentId,
      invoiceNo: no,
      subtotal: total,
      total,
      status: "ISSUED",
      ...(opts.tuition ? { items: { create: { feeTypeId: (await db.feeType.findFirstOrThrow({ where: { code: "TUI" } })).id, description: "Tuition", quantity: 1, unitAmount: total, amount: total } } } : {}),
    },
  })
}

async function payInvoice(invoiceId: string, amount: number) {
  return call(financePOST, "/x", { method: "POST", body: { invoiceId, amount, method: "CASH" } })
}

async function askNote(invoiceId: string, opts: { amount?: number; cancelAll?: boolean; reason?: string }) {
  return call(notesPOST, "/x", {
    method: "POST",
    body: { invoiceId, reason: opts.reason ?? "Wrong invoice line", ...(opts.cancelAll ? { cancelAll: true } : { amount: opts.amount }) },
  })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Credit school", nameAr: "Credit school", code: "C" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: new Date(Date.now() - 200 * 86400000), endDate: new Date(Date.now() + 100 * 86400000), isActive: true } })
  yearId = year.id
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  gradeId = grade.id
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "1A", nameAr: "1A" } })
  const feeType = await db.feeType.create({ data: { schoolId, code: "TUI", name: "Tuition", nameAr: "Tuition", amount: 1000 } })
  await db.feeStructure.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, feeTypeId: feeType.id, amount: 1000, isActive: true } })
  const studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "NO-C1", fullName: "Credit Child", fullNameAr: "Credit Child", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  studentId = student.id
  await db.enrollment.create({ data: { studentId, classRoomId: room.id, academicYearId: yearId } })
  parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Credit Parent", phone: "+967-9" } })
  await db.studentGuardian.create({ data: { studentId, guardianId: guardian.id, isPrimary: true } })
  const studentBUserId = await signInAs("STUDENT")
  const studentB = await db.student.create({
    data: { schoolId, userId: studentBUserId, studentNo: "NO-C2", fullName: "Credit Child B", fullNameAr: "Credit Child B", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  studentBId = studentB.id
  await db.enrollment.create({ data: { studentId: studentBId, classRoomId: room.id, academicYearId: yearId } })
  accountantId = await signInAs("ACCOUNTANT")
  admin2Id = await signInAs("SCHOOL_ADMIN")
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("M3 — asking and deciding", () => {
  it("the accountant cannot decide and the asker cannot decide — nobody moves money alone", async () => {
    const invoice = await makeInvoice("INV-CN-1", 1000)
    await sign("SCHOOL_ADMIN", adminId)
    const asked = await askNote(invoice.id, { amount: 100 })
    expect(asked.status).toBe(201)

    // The accountant holds finance:manage but never finance:approve.
    await sign("ACCOUNTANT", accountantId)
    const accountantSays = await call(notePATCH, "/x", { method: "PATCH", params: { id: asked.data.id }, body: { status: "APPROVED" } })
    expect(accountantSays.status).toBe(403)

    // The person who asked cannot decide.
    await sign("SCHOOL_ADMIN", adminId)
    const askerSays = await call(notePATCH, "/x", { method: "PATCH", params: { id: asked.data.id }, body: { status: "APPROVED" } })
    expect(askerSays.status).toBe(403)

    // Another person with finance:approve decides.
    await sign("SCHOOL_ADMIN", admin2Id)
    const decided = await call(notePATCH, "/x", { method: "PATCH", params: { id: asked.data.id }, body: { status: "APPROVED" } })
    expect(decided.status).toBe(200)
    const row = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(row.credited).toBe(100)
    expect(row.status).toBe("PARTIALLY_PAID")
  })

  it("two approvals at the same moment never credit past the total", async () => {
    const invoice = await makeInvoice("INV-CN-2", 500)
    await sign("SCHOOL_ADMIN", adminId)
    const a = await askNote(invoice.id, { amount: 500, reason: "Whole invoice wrong A" })
    const b = await askNote(invoice.id, { amount: 500, reason: "Whole invoice wrong B" })
    expect(a.status).toBe(201)
    expect(b.status).toBe(201)

    await sign("SCHOOL_ADMIN", admin2Id)
    const results = await Promise.all([
      call(notePATCH, "/x", { method: "PATCH", params: { id: a.data.id }, body: { status: "APPROVED" } }),
      call(notePATCH, "/x", { method: "PATCH", params: { id: b.data.id }, body: { status: "APPROVED" } }),
    ])
    const approved = results.filter((r) => r.status === 200)
    expect(approved).toHaveLength(1)
    const row = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(row.credited).toBe(500)
    expect(row.status).toBe("CANCELLED")
    const stillPending = await db.creditNote.findUniqueOrThrow({ where: { id: b.data.id } })
    expect(stillPending.status).not.toBe("APPROVED")
  })
})

describe("M3 — one owed amount everywhere", () => {
  it("invoice + part payment + credit note + refund: every API reads the SAME owed", async () => {
    const invoice = await makeInvoice("INV-CN-3", 1000)
    await sign("SCHOOL_ADMIN", adminId)
    const paid = await payInvoice(invoice.id, 400)
    expect(paid.status).toBe(201)

    await sign("SCHOOL_ADMIN", adminId)
    const note = await askNote(invoice.id, { amount: 300, reason: "Wrong transport line" })
    expect(note.status).toBe(201)
    await sign("SCHOOL_ADMIN", admin2Id)
    const decided = await call(notePATCH, "/x", { method: "PATCH", params: { id: note.data.id }, body: { status: "APPROVED" } })
    expect(decided.status).toBe(200)

    // credited 300, paid 400 → owed 300 everywhere.
    const owed = 300

    await sign("SCHOOL_ADMIN", adminId)
    const list = await call(financeGET, "/x?pageSize=100")
    const row = list.data.items.find((i: { id: string }) => i.id === invoice.id)
    expect(row.balance).toBe(owed)
    expect(row.credited).toBe(300)
    expect(row.toGiveBack).toBe(0)

    const st = await call(statementsGET, `/x?studentId=${studentId}`)
    const stRow = st.data.invoices.find((i: { id: string }) => i.id === invoice.id)
    expect(stRow.outstanding).toBe(owed)
    // The statement's totals add up: every invoice's outstanding, summed.
    expect(st.data.totals.outstanding).toBe(Math.round(st.data.invoices.reduce((sum: number, i: { outstanding: number }) => sum + i.outstanding, 0) * 100) / 100)
    expect(st.data.creditNotes.filter((c: { invoiceNo: string }) => c.invoiceNo === "INV-CN-3")).toHaveLength(1)

    // The family reads the same number on its own pages.
    await sign("PARENT", parentUserId)
    const fees = await call((await import("@/app/api/v1/portal/fees/route")).GET, "/x")
    const feeRow = fees.data.invoices.find((i: { id: string }) => i.id === invoice.id)
    expect(feeRow.balance).toBe(owed)
    expect(feeRow.creditNotes).toHaveLength(1)

    const summary = await call((await import("@/app/api/v1/portal/summary/route")).GET, "/x")
    const child = summary.data.children.find((c: { studentId: string }) => c.studentId === studentId)
    // The family's dashboard reads the SAME sum the statement reads — the
    // student's open invoices owe it together.
    expect(child.outstandingBalance).toBe(st.data.totals.outstanding)
  })
})

describe("M3 — the refund makes the family owe again (without a credit note)", () => {
  it("marking a refund as PAID adds to refunded and the status is worked out again", async () => {
    const invoice = await makeInvoice("INV-CN-4", 1000)
    await sign("SCHOOL_ADMIN", adminId)
    const paid = await payInvoice(invoice.id, 1000)
    expect(paid.status).toBe(201)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("PAID")

    await sign("SCHOOL_ADMIN", adminId)
    const payment = await db.payment.findFirstOrThrow({ where: { invoiceId: invoice.id } })
    const refund = await call(refundsPOST, "/x", { method: "POST", body: { paymentId: payment.id, amount: 500, reason: "Family overpaid the term" } })
    expect(refund.status).toBe(201)

    await sign("SCHOOL_ADMIN", admin2Id)
    const approved = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refund.data.id }, body: { status: "APPROVED" } })
    expect(approved.status).toBe(200)

    // Before the payout: owed 0, the money waits to be given back.
    const mid = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(mid.refunded).toBe(0)
    expect(mid.status).toBe("PAID")

    await sign("SCHOOL_ADMIN", adminId)
    const marked = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refund.data.id }, body: { status: "PAID", method: "CASH", reference: "CASH-BACK-1" } })
    expect(marked.status).toBe(200)

    const row = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(row.refunded).toBe(500)
    expect(row.status).toBe("PARTIALLY_PAID")

    const refundRow = await db.refund.findUniqueOrThrow({ where: { id: refund.data.id } })
    expect(refundRow.paidById).toBe(adminId)
    expect(refundRow.method).toBe("CASH")
    expect(refundRow.reference).toBe("CASH-BACK-1")
  })
})

describe("M3 — cancelling a wrong invoice", () => {
  it("nothing paid: the approval cancels the invoice and closes waiting requests", async () => {
    const invoice = await makeInvoice("INV-CN-5", 400)
    // A family request waits on it.
    await sign("PARENT", parentUserId)
    const { POST: intentsPOST } = await import("@/app/api/v1/online-payments/intents/route")
    const intent = await call(intentsPOST, "/x", { method: "POST", body: { invoiceId: invoice.id, amount: 100, method: "MANUAL" } })
    expect(intent.status).toBe(201)

    await sign("SCHOOL_ADMIN", adminId)
    const note = await askNote(invoice.id, { cancelAll: true, reason: "Invoice sent to the wrong class" })
    expect(note.status).toBe(201)
    expect(note.data.amount).toBe(400)

    await sign("SCHOOL_ADMIN", admin2Id)
    const decided = await call(notePATCH, "/x", { method: "PATCH", params: { id: note.data.id }, body: { status: "APPROVED" } })
    expect(decided.status).toBe(200)
    expect(decided.data.invoiceStatus).toBe("CANCELLED")

    const row = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(row.credited).toBe(400)
    expect(row.status).toBe("CANCELLED")

    // The waiting request closed in the same transaction — never paid.
    const closed = await db.paymentIntent.findUniqueOrThrow({ where: { id: intent.data.id } })
    expect(closed.status).toBe("CANCELLED")
  })

  it("something paid: the screen says what to give back and the payout cancels the invoice", async () => {
    const invoice = await makeInvoice("INV-CN-6", 800)
    await sign("SCHOOL_ADMIN", adminId)
    await payInvoice(invoice.id, 300)

    await sign("SCHOOL_ADMIN", adminId)
    const note = await askNote(invoice.id, { cancelAll: true, reason: "Duplicated invoice" })
    expect(note.status).toBe(201)
    expect(note.data.amount).toBe(800)

    await sign("SCHOOL_ADMIN", admin2Id)
    const decided = await call(notePATCH, "/x", { method: "PATCH", params: { id: note.data.id }, body: { status: "APPROVED" } })
    expect(decided.status).toBe(200)

    const row = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(row.credited).toBe(800)
    // owed 0, net paid 300 → PAID with 300 waiting to go back.
    expect(row.status).toBe("PAID")

    await sign("SCHOOL_ADMIN", adminId)
    const list = await call(financeGET, "/x?pageSize=100")
    const view = list.data.items.find((i: { id: string }) => i.id === invoice.id)
    expect(view.toGiveBack).toBe(300)
    expect(view.balance).toBe(0)

    // The give-back goes through the refunds that exist.
    const payment = await db.payment.findFirstOrThrow({ where: { invoiceId: invoice.id } })
    const refund = await call(refundsPOST, "/x", { method: "POST", body: { paymentId: payment.id, amount: 300, reason: "Cancelling a duplicated invoice" } })
    await sign("SCHOOL_ADMIN", admin2Id)
    await call(refundPATCH, "/x", { method: "PATCH", params: { id: refund.data.id }, body: { status: "APPROVED" } })
    await sign("SCHOOL_ADMIN", adminId)
    const marked = await call(refundPATCH, "/x", { method: "PATCH", params: { id: refund.data.id }, body: { status: "PAID", method: "CASH" } })
    expect(marked.status).toBe(200)

    const cancelled = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect(cancelled.refunded).toBe(300)
    expect(cancelled.status).toBe("CANCELLED")
    expect(cancelled.paid).toBe(300)
  })
})

describe("M3 — families and fee generation", () => {
  it("a family sees APPROVED credit notes only", async () => {
    const invoice = await makeInvoice("INV-CN-7", 200)
    await sign("SCHOOL_ADMIN", adminId)
    const pending = await askNote(invoice.id, { amount: 50, reason: "Waiting note" })
    await sign("SCHOOL_ADMIN", admin2Id)
    await call(notePATCH, "/x", { method: "PATCH", params: { id: pending.data.id }, body: { status: "REJECTED" } })
    await sign("SCHOOL_ADMIN", adminId)
    const approved = await askNote(invoice.id, { amount: 20, reason: "Approved note" })
    await sign("SCHOOL_ADMIN", admin2Id)
    await call(notePATCH, "/x", { method: "PATCH", params: { id: approved.data.id }, body: { status: "APPROVED" } })

    await sign("PARENT", parentUserId)
    const mine = await call(notesGET, "/x")
    const mineIds = mine.data.items.map((c: { id: string }) => c.id)
    expect(mineIds).toContain(approved.data.id)
    expect(mineIds).not.toContain(pending.data.id)
    for (const c of mine.data.items) expect(c.status).toBe("APPROVED")
  })

  it("a fully credited invoice no longer counts as billed; a partly credited one still does", async () => {
    // Student B: one tuition invoice, then a credit note takes the WHOLE
    // total off (money may still wait to be given back). Generation bills
    // them again — the fully credited invoice covers nobody.
    const full = await makeInvoice("INV-CN-8", 1000, { studentId: studentBId, tuition: true })
    await sign("SCHOOL_ADMIN", adminId)
    const fullNote = await askNote(full.id, { cancelAll: true, reason: "Wrong student entirely" })
    expect(fullNote.status).toBe(201)
    await sign("SCHOOL_ADMIN", admin2Id)
    expect((await call(notePATCH, "/x", { method: "PATCH", params: { id: fullNote.data.id }, body: { status: "APPROVED" } })).status).toBe(200)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: full.id } })).status).toBe("CANCELLED")

    // Student A: a tuition invoice with only a PART credit — it still covers
    // tuition, so generation skips them.
    const part = await makeInvoice("INV-CN-9", 1000, { tuition: true })
    await sign("SCHOOL_ADMIN", adminId)
    const partNote = await askNote(part.id, { amount: 300, reason: "Only the transport line was wrong" })
    await sign("SCHOOL_ADMIN", admin2Id)
    expect((await call(notePATCH, "/x", { method: "PATCH", params: { id: partNote.data.id }, body: { status: "APPROVED" } })).status).toBe(200)

    await sign("SCHOOL_ADMIN", adminId)
    const res = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } })
    expect(res.status).toBe(201)
    expect(res.data.invoices).toBe(1) // student B only
    const billed = res.data.billed[0]
    expect(billed.studentId).toBe(studentBId)
    expect(res.data.skipped.map((sk: { studentId: string }) => sk.studentId)).toContain(studentId)
  })
})
