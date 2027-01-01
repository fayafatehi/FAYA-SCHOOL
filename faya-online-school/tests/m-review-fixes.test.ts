/**
 * The review of M1 to M5, point by point: what was open on
 * feat/m5-closing (0b257c6) and has to stay repaired.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { buildCountBody, buildCreditNoteBody, buildPlanBody, monthlyDates } from "@/lib/finance-forms"
import { owedAfterRefund } from "@/lib/invoice-money"
import { owedInTotal } from "@/lib/finance-totals"
import { docCode } from "@/lib/verify"
import { GET as financeGET, POST as financePOST } from "@/app/api/v1/finance/route"
import { PATCH as invoicePATCH } from "@/app/api/v1/finance/invoices/[id]/route"
import { POST as refundsPOST } from "@/app/api/v1/finance/refunds/route"
import { PATCH as refundPATCH } from "@/app/api/v1/finance/refunds/[id]/route"
import { GET as notesGET, POST as notesPOST } from "@/app/api/v1/finance/credit-notes/route"
import { PATCH as notePATCH } from "@/app/api/v1/finance/credit-notes/[id]/route"
import { POST as generatePOST } from "@/app/api/v1/finance/fee-structures/generate/route"
import { POST as planPOST } from "@/app/api/v1/finance/instalments/route"
import { GET as closingsGET, POST as closingsPOST } from "@/app/api/v1/finance/closings/route"
import { PATCH as closingPATCH, POST as recountPOST } from "@/app/api/v1/finance/closings/[id]/route"
import { POST as requestPOST } from "@/app/api/v1/online-payments/intents/route"
import { POST as confirmPOST } from "@/app/api/v1/online-payments/intents/[id]/confirm/route"
import { GET as feesGET } from "@/app/api/v1/portal/fees/route"
import { GET as verifyGET } from "@/app/api/v1/verify/[code]/route"

jest.setTimeout(120_000)

const REASON = "ZZ the father complained about us"
const day = (n: number) => new Date(Math.floor(Date.now() / 864e5) * 864e5 + n * 864e5)
const typed = (n: number) => day(n).toISOString().slice(0, 10)
let accountant = "", admin = "", admin2 = "", parent = "", blocked = "", tuition = ""

const post = (handler: Parameters<typeof call>[0], body: unknown, id?: string) => call(handler, "/x", { method: "POST", body, ...(id ? { params: { id } } : {}) })
const patch = (handler: Parameters<typeof call>[0], id: string, body: unknown) => call(handler, "/x", { method: "PATCH", body, params: { id } })
const row = (id: string) => db.invoice.findUniqueOrThrow({ where: { id } })

async function invoice(amount: number, extra: object = {}): Promise<string> {
  await signInAs("ACCOUNTANT", accountant)
  const res = await call(financePOST, "/x?kind=invoice", { method: "POST", body: { studentId: "child", items: [{ description: "Tuition", unitAmount: amount }], ...extra } })
  expect(res.status).toBe(201)
  return res.data.id
}
async function pay(invoiceId: string, amount: number, method = "CASH", reference = ""): Promise<string> {
  await signInAs("ACCOUNTANT", accountant)
  const res = await post(financePOST, { invoiceId, amount, method, reference })
  expect(res.status).toBe(201)
  return res.data.id
}
async function credit(invoiceId: string, amount?: number): Promise<string> {
  await signInAs("ACCOUNTANT", accountant)
  const res = await post(notesPOST, buildCreditNoteBody({ invoiceId, whole: amount === undefined, amount: amount ?? 0, reason: REASON }))
  expect(res.status).toBe(201)
  return res.data.id
}
async function approve(noteId: string) {
  await signInAs("SCHOOL_ADMIN", admin)
  expect((await patch(notePATCH, noteId, { status: "APPROVED" })).status).toBe(200)
}
async function request(invoiceId: string, amount: number): Promise<string> {
  await signInAs("PARENT", parent)
  const res = await post(requestPOST, { invoiceId, amount, method: "MANUAL" })
  expect(res.status).toBe(201)
  return res.data.id
}
const notices = (userId: string) => db.notification.count({ where: { userId } })
/** Takes all open money into a closing that is counted exactly. */
async function closeExactly() {
  await signInAs("ACCOUNTANT", accountant)
  const seen = (await call(closingsGET, "/x")).data.channels as { method: string; walletName: string | null }[]
  if (seen.length === 0) return
  const counted = seen.map((c) => ({ method: c.method, walletName: c.walletName ?? "", amount: 0 }))
  expect((await post(closingsPOST, { counted, note: "test" })).status).toBe(201)
}

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "S", nameAr: "S", code: "S", timezone: "Asia/Aden" } })
  await db.academicYear.create({ data: { id: "year", schoolId: "school", name: "Y", nameAr: "Y", startDate: day(-100), endDate: day(200), isActive: true } })
  await db.gradeLevel.create({ data: { id: "grade", schoolId: "school", name: "G", nameAr: "G", level: 1 } })
  await db.classRoom.create({ data: { id: "room", schoolId: "school", academicYearId: "year", gradeLevelId: "grade", name: "1", nameAr: "1" } })
  tuition = (await db.feeType.create({ data: { schoolId: "school", code: "TUI", name: "T", nameAr: "T", amount: 1000 } })).id
  await db.feeStructure.create({ data: { schoolId: "school", academicYearId: "year", gradeLevelId: "grade", feeTypeId: tuition, amount: 1000 } })
  await db.student.create({ data: { id: "child", schoolId: "school", studentNo: "1", fullName: "Child", gender: "MALE", dateOfBirth: day(-3000) } })
  await db.enrollment.create({ data: { studentId: "child", classRoomId: "room", academicYearId: "year", status: "ACTIVE" } })
  accountant = await signInAs("ACCOUNTANT"); admin = await signInAs("SCHOOL_ADMIN"); admin2 = await signInAs("SCHOOL_ADMIN"); parent = await signInAs("PARENT"); blocked = await signInAs("PARENT")
  for (const [userId, accessBlocked] of [[parent, false], [blocked, true]] as const) {
    const g = await db.guardian.create({ data: { userId, fullName: userId, phone: userId } })
    await db.studentGuardian.create({ data: { studentId: "child", guardianId: g.id, accessBlocked } })
  }
})
afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("what a family hears and reads", () => {
  it("a blocked guardian hears nothing, whoever settles the invoice, and the family does", async () => {
    // By a credit note, by the office's own payment, by another request.
    const byNote = await invoice(1000); await request(byNote, 1000)
    const byPayment = await invoice(1000); await request(byPayment, 1000)
    const byRequest = await invoice(1000); const first = await request(byRequest, 1000)
    await db.paymentIntent.create({ data: { schoolId: "school", invoiceId: byRequest, amount: 10, method: "MANUAL", status: "AWAITING_CONFIRMATION", createdById: blocked } })

    let before = await notices(parent)
    await approve(await credit(byNote))
    expect(await notices(parent)).toBe(before + 1)
    before = await notices(parent)
    await pay(byPayment, 1000)
    expect(await notices(parent)).toBe(before + 1)
    before = await notices(parent)
    expect((await post(confirmPOST, undefined, first)).status).toBe(201)
    expect(await notices(parent)).toBe(before + 1)

    expect(await notices(blocked)).toBe(0)
    expect(await db.paymentIntent.count({ where: { status: "AWAITING_CONFIRMATION" } })).toBe(0)
    expect((await db.notification.findMany()).some((n) => JSON.stringify(n).includes("ZZ"))).toBe(false)
  })

  it("a family gets no waiting or refused credit note, whatever it asks for, and never the reason or a name", async () => {
    const id = await invoice(1000)
    const waiting = await credit(id, 100)
    const refused = await credit(id, 50)
    await signInAs("SCHOOL_ADMIN", admin); await patch(notePATCH, refused, { status: "REJECTED" })
    const ok = await credit(id, 20); await approve(ok)

    for (const status of ["", "PENDING", "REJECTED", "APPROVED"]) {
      await signInAs("PARENT", parent)
      const res = await call(notesGET, `/x?status=${status}`)
      const ids = res.data.items.map((n: { id: string }) => n.id)
      expect(ids).toContain(ok)
      expect(ids).not.toContain(waiting)
      expect(ids).not.toContain(refused)
      expect(res.text).not.toContain("ZZ")
      expect(res.text).not.toContain("requestedBy")
      await signInAs("SCHOOL_ADMIN", admin)
      const staff = await call(notesGET, `/x?status=${status || "PENDING"}`)
      expect(staff.text).toContain("ZZ")
    }
    const check = async (noteId: string) => (await call(verifyGET, "/x", { params: { code: docCode("CREDIT_NOTE", noteId) } })).text
    expect(await check(ok)).toContain("CRN-")
    expect(await check(waiting)).not.toContain("CRN-")
  })
})

describe("the daily closing", () => {
  it("money that nobody counted is refused and named, and cash from a family's request can be counted", async () => {
    await closeExactly()
    const id = await invoice(5000)
    await pay(id, 700)
    const asked = await request(id, 300)
    await signInAs("ACCOUNTANT", accountant)
    expect((await post(confirmPOST, undefined, asked)).status).toBe(201)

    const before = await db.closing.count()
    const list = (await call(closingsGET, "/x")).data
    expect(list.channels).toEqual([{ method: "CASH", walletName: null }, { method: "MANUAL", walletName: null }])
    expect(JSON.stringify(list.channels)).not.toMatch(/\d/)

    const silent = await post(closingsPOST, buildCountBody(list.channels, {}, ""))
    expect([silent.status, silent.error.code, silent.error.details]).toEqual([422, "COUNT_MISSING", { channels: list.channels }])
    const half = await post(closingsPOST, buildCountBody(list.channels, { "CASH|": "700" }, "with a reason"))
    expect([half.status, half.error.details.channels]).toEqual([422, [{ method: "MANUAL", walletName: null }]])
    expect(await db.closing.count()).toBe(before)

    const all = await post(closingsPOST, buildCountBody(list.channels, { "CASH|": "700", "MANUAL|": "300" }, ""))
    expect(all.status).toBe(201)
    expect(all.data.lines.map((l: { difference: number }) => l.difference)).toEqual([0, 0])
  })

  it("nought is a count: it shows the whole sum as missing and needs a reason", async () => {
    await pay(await invoice(60), 60)
    expect((await post(closingsPOST, { counted: [{ method: "CASH", amount: 0 }] })).status).toBe(422)
    const res = await post(closingsPOST, { counted: [{ method: "CASH", amount: 0 }], note: "stolen" })
    expect([res.status, res.data.lines[0].difference]).toEqual([201, -60])
  })

  it("after it was sent back it has to be counted again, and whoever counts cannot confirm", async () => {
    await pay(await invoice(100), 100)
    const { id } = (await post(closingsPOST, { counted: [{ method: "CASH", amount: 90 }], note: "ten missing" })).data
    await signInAs("SCHOOL_ADMIN", admin)
    expect((await patch(closingPATCH, id, { action: "SEND_BACK", reason: "count the drawer" })).status).toBe(200)
    expect(await db.closing.findUniqueOrThrow({ where: { id } })).toEqual(expect.objectContaining({ status: "SENT_BACK", note: "ten missing", sentBackReason: "count the drawer" }))
    // Not with the old counts.
    expect((await patch(closingPATCH, id, { action: "CONFIRM" })).status).toBe(409)

    // The administrator counts, so the administrator cannot confirm.
    expect((await post(recountPOST, { counted: [{ method: "CASH", amount: 100 }] }, id)).status).toBe(200)
    expect((await patch(closingPATCH, id, { action: "CONFIRM" })).status).toBe(403)
    // Own count back to the accountant: always possible.
    expect((await patch(closingPATCH, id, { action: "SEND_BACK", reason: "you count it" })).status).toBe(200)
    await signInAs("ACCOUNTANT", accountant)
    expect((await post(recountPOST, { counted: [] }, id)).error.code).toBe("COUNT_MISSING")
    expect((await db.closing.findUniqueOrThrow({ where: { id } })).status).toBe("SENT_BACK")
    expect((await post(recountPOST, { counted: [{ method: "CASH", amount: 100 }] }, id)).status).toBe(200)
    await signInAs("SCHOOL_ADMIN", admin)
    expect((await patch(closingPATCH, id, { action: "CONFIRM" })).status).toBe(200)
    await signInAs("ACCOUNTANT", accountant)
    expect((await post(recountPOST, { counted: [{ method: "CASH", amount: 1 }], note: "x" }, id)).status).toBe(409)
  })

  it("a confirmation and a new count at the same moment never change a confirmed closing", async () => {
    for (let n = 0; n < 5; n++) {
      await pay(await invoice(100), 100)
      const { id } = (await post(closingsPOST, { counted: [{ method: "CASH", amount: 100 }] })).data
      await signInAs("SCHOOL_ADMIN", admin); await patch(closingPATCH, id, { action: "SEND_BACK", reason: "again please" })
      await signInAs("SCHOOL_ADMIN", admin2)
      await Promise.all([post(recountPOST, { counted: [{ method: "CASH", amount: 1 }], note: "x" }, id), patch(closingPATCH, id, { action: "CONFIRM" })])
      const after = await db.closing.findUniqueOrThrow({ where: { id }, include: { lines: true } })
      // The same person counted: whatever came first, it is not confirmed.
      expect([after.status, after.closedById, after.lines[0].counted]).toEqual(["OPEN", admin2, 1])
    }
  })

  it("a payment saved while a closing read the money is taken by the next one", async () => {
    await closeExactly()
    const id = await invoice(500)
    await pay(id, 10)
    expect((await post(closingsPOST, { counted: [{ method: "CASH", amount: 10 }] })).status).toBe(201)
    const last = await db.closing.findFirstOrThrow({ orderBy: { to: "desc" } })
    // Its time is before the end of that closing, but the closing never saw it.
    await db.payment.create({ data: { id: "late", invoiceId: id, receiptNo: "LATE", amount: 50, paidAt: new Date(last.to.getTime() - 5) } })
    const res = await post(closingsPOST, { counted: [{ method: "CASH", amount: 50 }] })
    expect(res.status).toBe(201)
    expect((await db.payment.findUniqueOrThrow({ where: { id: "late" } })).closingId).toBe(res.data.id)
  })
})

describe("what is owed", () => {
  it("a full scholarship is settled when approved and is not billed again", async () => {
    const id = await invoice(1, { items: [{ feeTypeId: tuition, description: "Tuition", unitAmount: 1000 }], discount: 1000, discountReason: "Full scholarship", academicYearId: "year" })
    await signInAs("SCHOOL_ADMIN", admin)
    expect((await patch(invoicePATCH, id, { action: "APPROVE" })).status).toBe(200)
    expect(await row(id)).toEqual(expect.objectContaining({ total: 0, status: "PAID" }))
    const again = await post(generatePOST, { academicYearId: "year", gradeLevelId: "grade" })
    expect([again.status, again.data.invoices, again.data.skipped.length]).toEqual([201, 0, 1])
  })

  it("the refund screen's amount is what the family owes afterwards", async () => {
    // [total, paid, credited, refund]
    for (const [total, paid, credited, amount] of [[1000, 1000, 1000, 1000], [1000, 400, 1000, 400], [1000, 1000, 300, 500], [1000, 1000, 0, 200], [1000, 600, 0, 600]]) {
      const id = await invoice(total)
      const payment = await pay(id, paid)
      if (credited) await approve(await credit(id, credited === total ? undefined : credited))
      const read = async () => { await signInAs("ACCOUNTANT", accountant); return (await call(financeGET, "/x?pageSize=100")).data.items.find((i: { id: string }) => i.id === id) }
      const shown = await read()
      const said = owedAfterRefund({ owed: shown.balance, toGiveBack: shown.toGiveBack }, amount)
      const refund = (await post(refundsPOST, { paymentId: payment, amount, reason: "back to the family" })).data.id
      await signInAs("SCHOOL_ADMIN", admin); await patch(refundPATCH, refund, { status: "APPROVED" })
      await signInAs("ACCOUNTANT", accountant)
      // How the money went back is part of it.
      expect((await patch(refundPATCH, refund, { status: "PAID" })).status).toBe(422)
      expect((await patch(refundPATCH, refund, { status: "PAID", method: "CASH" })).status).toBe(200)
      expect([total, paid, credited, amount, (await read()).balance]).toEqual([total, paid, credited, amount, said])
    }
  })

  it("the outstanding sum never takes one family's money off another's debt", async () => {
    const before = await owedInTotal()
    const overpaid = await invoice(1000); await pay(overpaid, 1000); await approve(await credit(overpaid, 400))
    await invoice(70)
    expect(await owedInTotal()).toBe(before + 70)
    await signInAs("ACCOUNTANT", accountant)
    expect((await call(financeGET, "/x?kind=summary")).data.outstandingTotal).toBe(before + 70)
  })

  it("two refunds paid at the same moment: both answers are ordinary and the sums are right", async () => {
    for (let n = 0; n < 4; n++) {
      const id = await invoice(1000)
      const payment = await pay(id, 500)
      const ids = [(await post(refundsPOST, { paymentId: payment, amount: 100, reason: "one of two" })).data.id, (await post(refundsPOST, { paymentId: payment, amount: 100, reason: "two of two" })).data.id]
      await signInAs("SCHOOL_ADMIN", admin2)
      for (const r of ids) await patch(refundPATCH, r, { status: "APPROVED" })
      const answers = await Promise.all(ids.map((r) => patch(refundPATCH, r, { status: "PAID", method: "CASH" })))
      for (const a of answers) expect([200, 409]).toContain(a.status)
      const paidOut = await db.refund.count({ where: { id: { in: ids }, status: "PAID" } })
      expect((await row(id)).refunded).toBe(paidOut * 100)
    }
  })

  it("a payment and a credit note at the same moment leave the right status", async () => {
    for (let n = 0; n < 6; n++) {
      const id = await invoice(1000)
      await pay(id, 400)
      const note = await credit(id, 300)
      await signInAs("SCHOOL_ADMIN", admin)
      await Promise.all([patch(notePATCH, note, { status: "APPROVED" }), post(financePOST, { invoiceId: id, amount: 300, method: "CASH" })])
      const r = await row(id)
      expect(r.status).toBe(r.total - r.credited - r.paid + r.refunded > 0.001 ? "PARTIALLY_PAID" : "PAID")
    }
  })
})

describe("instalments and late money", () => {
  it("an invoice without a plan is late after its own date, for staff and family, and the filter finds it", async () => {
    const late = await invoice(900, { dueDate: typed(-10) })
    const planned = await invoice(900); await post(planPOST, buildPlanBody({ invoiceId: planned }, { dueDates: [typed(-3), typed(40)], reason: "agreed" }))
    const soon = await invoice(900, { dueDate: typed(10) })
    const list = (await call(financeGET, "/x?status=OVERDUE&pageSize=100")).data
    const ids = list.items.map((i: { id: string }) => i.id)
    expect(ids).toEqual(expect.arrayContaining([late, planned]))
    expect(ids).not.toContain(soon)
    expect(list.meta.total).toBe(ids.length)
    expect(list.items.find((i: { id: string }) => i.id === late)).toEqual(expect.objectContaining({ overdueAmount: 900, nextDueAmount: 900, status: "ISSUED" }))
    expect(list.items.find((i: { id: string }) => i.id === planned).overdueAmount).toBe(450)
    await signInAs("PARENT", parent)
    const mine = (await call(feesGET, "/x?studentId=child")).data.invoices
    expect(mine.find((i: { id: string }) => i.id === late).overdueAmount).toBe(900)
  })

  it("the school's own dates are kept, and the reason stays with the plan for staff only", async () => {
    const id = await invoice(1000)
    const dueDates = [typed(5), typed(70), typed(190)]
    expect((await post(planPOST, buildPlanBody({ invoiceId: id }, { dueDates, reason: REASON }))).status).toBe(201)
    const plan = await db.instalment.findMany({ where: { invoiceId: id }, orderBy: { number: "asc" } })
    expect(plan.map((p) => p.dueDate.toISOString().slice(0, 10))).toEqual(dueDates)
    const mine = async () => (await call(financeGET, "/x?studentId=child&pageSize=100")).data.items.find((i: { id: string }) => i.id === id)
    expect((await mine()).planReason).toBe(REASON)
    await signInAs("PARENT", parent)
    expect((await mine()).planReason).toBeNull()
  })

  it("dates that don't go up, a missing date and parts of nothing are refused, and nothing is written", async () => {
    const id = await invoice(5)
    for (const dueDates of [[typed(5), typed(5)], [typed(9), typed(5)], [typed(5), ""], Array.from({ length: 12 }, (_, i) => typed(i + 1))]) {
      expect((await post(planPOST, buildPlanBody({ invoiceId: id }, { dueDates, reason: "abc" }))).status).toBe(422)
    }
    expect(await db.instalment.count({ where: { invoiceId: id } })).toBe(0)
  })

  it("the form fills the dates a calendar month apart", () => {
    expect(monthlyDates("2027-01-31", 4)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"])
    expect(monthlyDates("2027-11-15", 3)).toEqual(["2027-11-15", "2027-12-15", "2028-01-15"])
  })

  it("a part of an invoice can be taken off from the screen's own body", async () => {
    const id = await invoice(1000)
    await approve(await credit(id, 250.5))
    expect(await row(id)).toEqual(expect.objectContaining({ credited: 250.5, status: "PARTIALLY_PAID" }))
  })
})
