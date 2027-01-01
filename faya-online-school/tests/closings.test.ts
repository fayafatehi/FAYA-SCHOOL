/**
 * M5 — the daily closing. One Serializable transaction claims every payment
 * and every refund marked as paid that is in NO closing yet, up to this
 * moment: nothing lands in two closings and nothing falls between two. The
 * server works out the expected sums and the differences from the counted
 * numbers; a difference needs a reason; finance:approve confirms or sends
 * back (never the person who closed it); a sent-back closing takes new
 * counts on the same payments; a confirmed closing never changes.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { POST as closingsPOST } from "@/app/api/v1/finance/closings/route"
import { GET as closingsGET } from "@/app/api/v1/finance/closings/route"
import { PATCH as closingPATCH } from "@/app/api/v1/finance/closings/[id]/route"
import { POST as closingRecount } from "@/app/api/v1/finance/closings/[id]/route"
import { buildPaymentBody } from "@/lib/finance-forms"

jest.setTimeout(240_000)

let schoolId = ""
let invoiceId = ""
let adminId = ""
let admin2Id = ""

async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

async function pay(amount: number, method: string, walletName?: string) {
  // M2: WALLET and BANK_TRANSFER carry a reference.
  const ref = method === "WALLET" || method === "BANK_TRANSFER" ? `TRF-${amount}-${walletName ?? "b"}` : ""
  return call(financePOST, "/x", {
    method: "POST",
    body: buildPaymentBody({ invoiceId, amount, method, reference: ref, ...(method === "WALLET" ? { walletId: walletName === "W1" ? "w1" : "w2" } : {}) }),
  })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Closing school", nameAr: "Closing school", code: "K", timezone: "Asia/Aden" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({ data: { schoolId, userId: studentUserId, studentNo: "NO-K", fullName: "Closing Child", fullNameAr: "Closing Child", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
  const invoice = await db.invoice.create({ data: { schoolId, studentId: student.id, invoiceNo: "INV-K-1", subtotal: 100000, total: 100000, status: "ISSUED" } })
  invoiceId = invoice.id
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: year.id } })
  await db.setting.create({
    data: { key: "finance.wallets", value: JSON.stringify([{ id: "w1", name: "W One", nameAr: "محفظة", number: "111", active: true }, { id: "w2", name: "W Two", nameAr: "محفظة ٢", number: "222", active: true }]) },
  })
  await signInAs("SCHOOL_ADMIN")
  admin2Id = await signInAs("SCHOOL_ADMIN")
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("M5 — the first closing", () => {
  it("claims every payment and paid refund in every method and two wallets, in one transaction", async () => {
    // Money in every channel: cash, bank, wallet 1, wallet 2 — plus a
    // refund paid back through wallet 1.
    const r1 = await pay(100, "CASH")
    const r2 = await pay(200, "BANK_TRANSFER", undefined)
    const r3 = await pay(300, "WALLET", "W1")
    const r4 = await pay(50, "WALLET", "W1")
    const r5 = await pay(70, "WALLET", "W2")
    console.log("PAYRESULTS:", JSON.stringify([r1.status, r2.status, r3.status, r4.status, r5.status]))
    const allPayments = await db.payment.findMany({ where: { invoiceId } })
    console.log("PAYMENTS:", JSON.stringify(allPayments.map((p) => ({ m: p.method, w: p.walletName, a: p.amount }))))
    const w1Payment = await db.payment.findFirstOrThrow({ where: { invoiceId, method: "WALLET", walletName: "W One" }, orderBy: { paidAt: "asc" } })
    await db.refund.create({ data: { schoolId, paymentId: w1Payment.id, amount: 30, reason: "Overpaid the wallet", status: "PAID", paidById: adminId, paidAt: new Date(), method: "WALLET", walletName: "W One" } })
    // A PENDING refund is NOT counted — the money has not left.
    const cashPayment = await db.payment.findFirstOrThrow({ where: { invoiceId, method: "CASH" } })
    await db.refund.create({ data: { schoolId, paymentId: cashPayment.id, amount: 10, reason: "Waiting approval", status: "APPROVED" } })

    await sign("SCHOOL_ADMIN", adminId)
    const res = await call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 100 }, { method: "BANK_TRANSFER", amount: 200 }, { method: "WALLET", walletName: "W One", amount: 320 }, { method: "WALLET", walletName: "W Two", amount: 70 }] } })
    expect(res.status).toBe(201)
    type Line = { method: string; walletName: string | null; countPayments: number; received: number; givenBack: number; expected: number; counted: number | null; difference: number | null }
    const lines = new Map<string, Line>(
      res.data.lines.map((l: Line): [string, Line] => [
        `${l.method}|${l.walletName ?? ""}`,
        l,
      ])
    )
    const cash = lines.get("CASH|")!
    expect(cash.received).toBe(100)
    expect(cash.givenBack).toBe(0)
    expect(cash.expected).toBe(100)
    expect(cash.counted).toBe(100)
    expect(cash.difference).toBe(0)
    const w1 = lines.get("WALLET|W One")!
    expect(w1.received).toBe(350)
    expect(w1.givenBack).toBe(30)
    expect(w1.expected).toBe(320)
    const w2 = lines.get("WALLET|W Two")!
    expect(w2.expected).toBe(70)
    // The counted money matches everywhere: no differences.
    for (const l of res.data.lines) expect(l.difference).toBe(0)
    // Every claimed row carries the closing's id in the database.
    const claimed = await db.payment.count({ where: { invoiceId, closingId: { not: null } } })
    expect(claimed).toBe(5)
    const claimedRefunds = await db.refund.count({ where: { closingId: { not: null } } })
    expect(claimedRefunds).toBe(1)
    const stillOpen = await db.refund.count({ where: { closingId: null, status: "APPROVED" } })
    expect(stillOpen).toBe(1)
  })

  it("refuses without a reason when something differs, and books the difference with one", async () => {
    await pay(100, "CASH")
    await sign("SCHOOL_ADMIN", adminId)
    // The drawer is missing 40 — no reason: refused, nothing booked.
    const noReason = await call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 60 }] } })
    expect(noReason.status).toBe(422)
    const stillNone = await db.closing.count()
    expect(stillNone).toBe(1)
    // With the reason: booked, difference −40 on the closing.
    const withReason = await call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 60 }], note: "Small change handed without a receipt" } })
    expect(withReason.status).toBe(201)
    const cash = withReason.data.lines.find((l: { method: string }) => l.method === "CASH")
    expect(cash.difference).toBe(-40)
  })

  it("a payment DURING the closing lands in the SECOND closing, not between two", async () => {
    // Close, then pay, then close again: the second holds ONLY what is new.
    await sign("SCHOOL_ADMIN", adminId)
    await pay(25, "CASH")
    const second = await call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 25 }] } })
    expect(second.status).toBe(201)
    expect(second.data.lines.find((l: { method: string }) => l.method === "CASH").received).toBe(25)
    // createdAt has second precision and the closings can tie on it — order
    // by the window instead.
    const allClosings = await db.closing.findMany({ orderBy: { from: "asc" } })
    const first = allClosings[0]
    const secondRow = allClosings[allClosings.length - 1]
    // The next closing starts exactly where the PREVIOUS one ended — no
    // money falls between two.
    const previous = allClosings[allClosings.length - 2]
    expect(secondRow.from.getTime()).toBe(previous.to.getTime())
    expect(first.from.getTime()).toBe(new Date("2026-12-31T21:00:00.000Z").getTime()) // the beginning of today in Aden
    // Nothing is in two closings.
    const double = await db.payment.count({ where: { closingId: { not: null } } })
    const all = await db.payment.count()
    expect(double).toBe(all)
  })
})

describe("M5 — decisions", () => {
  it("two closings at the same moment: one takes the money, the other is refused", async () => {
    await pay(20, "CASH")
    await sign("SCHOOL_ADMIN", adminId)
    const [a, b] = await Promise.all([
      call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 20 }] } }),
      call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 20 }] } }),
    ])
    const ok = [a, b].filter((r) => r.status === 201)
    expect(ok).toHaveLength(1)
    // On the single-connection SQLite the loser sees the winner's claims.
    for (const r of [a, b].filter((x) => x.status !== 201)) {
      expect(r.status).toBe(409)
    }
    const booked = await db.payment.findFirstOrThrow({ where: { amount: 20 }, select: { closingId: true } })
    expect(booked.closingId).not.toBeNull()
  })

  it("the closer cannot confirm (403); the approver confirms and a confirmed closing never changes", async () => {
    await pay(10, "CASH")
    await sign("SCHOOL_ADMIN", adminId)
    const made = await call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 10 }] } })
    expect(made.status).toBe(201)

    // The same person confirming: 403.
    const self = await call(closingPATCH, "/x", { method: "PATCH", params: { id: made.data.id }, body: { action: "CONFIRM" } })
    expect(self.status).toBe(403)

    // The accountant has no finance:approve: 403.
    const accountantId = await signInAs("ACCOUNTANT")
    await sign("ACCOUNTANT", accountantId)
    const accountant = await call(closingPATCH, "/x", { method: "PATCH", params: { id: made.data.id }, body: { action: "CONFIRM" } })
    expect(accountant.status).toBe(403)

    // Another approver confirms.
    await sign("SCHOOL_ADMIN", admin2Id)
    const confirmed = await call(closingPATCH, "/x", { method: "PATCH", params: { id: made.data.id }, body: { action: "CONFIRM" } })
    expect(confirmed.status).toBe(200)
    // Confirmed never changes again.
    const again = await call(closingPATCH, "/x", { method: "PATCH", params: { id: made.data.id }, body: { action: "SEND_BACK", reason: "No" } })
    expect(again.status).toBe(409)
    const recount = await call(closingRecount, "/x", { method: "POST", params: { id: made.data.id }, body: { counted: [{ method: "CASH", amount: 10 }] } })
    expect(recount.status).toBe(409)
  })

  it("sent back: new counts on the same payments, the old counts stay in the log", async () => {
    await pay(15, "CASH")
    await sign("SCHOOL_ADMIN", adminId)
    const made = await call(closingsPOST, "/x", { method: "POST", body: { counted: [{ method: "CASH", amount: 15 }] } })
    expect(made.status).toBe(201)

    await sign("SCHOOL_ADMIN", admin2Id)
    const back = await call(closingPATCH, "/x", { method: "PATCH", params: { id: made.data.id }, body: { action: "SEND_BACK", reason: "The wallet was not counted at all" } })
    expect(back.status).toBe(200)
    const row = await db.closing.findUniqueOrThrow({ where: { id: made.data.id } })
    expect(row.status).toBe("SENT_BACK")

    // The send-back kept the old counted numbers in the log (as amounts).
    const audit = await db.auditLog.findFirst({ where: { entity: "Closing", entityId: made.data.id, meta: { contains: "oldCounts" } } })
    expect(audit).not.toBeNull()
    expect(audit!.meta).toContain('"counted":15')

    // New counts on the SAME payments — the set does not grow.
    const beforePayments = await db.payment.count({ where: { closingId: made.data.id } })
    const recount = await call(closingRecount, "/x", { method: "POST", params: { id: made.data.id }, body: { counted: [{ method: "CASH", amount: 14 }], note: "One coin missing" } })
    expect(recount.status).toBe(200)
    expect(recount.data.lines[0].expected).toBe(15)
    expect(recount.data.lines[0].counted).toBe(14)
    expect(recount.data.lines[0].difference).toBe(-1)
    const afterPayments = await db.payment.count({ where: { closingId: made.data.id } })
    expect(afterPayments).toBe(beforePayments)
    const reopened = await db.closing.findUniqueOrThrow({ where: { id: made.data.id } })
    expect(reopened.status).toBe("OPEN")
  })
})

describe("M5 — reading the closings", () => {
  it("the list carries the once-only note about older money", async () => {
    await sign("SCHOOL_ADMIN", adminId)
    const list = await call(closingsGET, "/x")
    expect(list.status).toBe(200)
    expect(list.data.items.length).toBeGreaterThanOrEqual(3)
    // The school's money in this test all closes; the older bucket says 0.
    expect(list.data.older.payments).toBe(0)
  })
})
