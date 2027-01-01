/**
 * M2 — payment by wallet. The school keeps its own wallet list (Setting
 * "finance.wallets", ships empty); method WALLET in POST finance and in the
 * payment intents, with the wallet's name stored as it was on that day; a
 * reference is required for WALLET and BANK_TRANSFER (staff too); the same
 * reference twice is refused with the earlier receipt number unless the
 * staff member books it again on purpose (sameTransfer — logged); a family's
 * request is accepted without a word and finance sees the duplicate warning
 * beside it.
 *
 * Faults on main: WALLET answered 422 as an unknown method; staff could save
 * a transfer without a reference; two payments with reference TRF-1 both went
 * through without a word.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { POST as intentsPOST } from "@/app/api/v1/online-payments/intents/route"
import { GET as intentsGET } from "@/app/api/v1/online-payments/intents/route"
import { POST as confirmPOST } from "@/app/api/v1/online-payments/intents/[id]/confirm/route"
import { buildPaymentBody, buildIntentBody } from "@/lib/finance-forms"
import { parseWallets, normalizeReference } from "@/lib/wallets"

jest.setTimeout(240_000)

let schoolId = ""
let invoiceA = ""
let invoiceB = ""
let parentUserId = ""

const WALLETS = [
  { id: "w-live", name: "Jaibi Wallet", nameAr: "محفظة جيبي", number: "777000111", active: true },
  { id: "w-old", name: "Old Purse", nameAr: "محفظة قديمة", number: "700000999", active: false },
]

async function pay(body: ReturnType<typeof buildPaymentBody>) {
  return call(financePOST, "/x", { method: "POST", body })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Wallet school", nameAr: "Wallet school", code: "W" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: new Date("2026-08-01"), endDate: new Date("2027-06-30"), isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId, userId: studentUserId, studentNo: "NO-W1", fullName: "Wallet Child", fullNameAr: "Wallet Child", gender: "MALE", dateOfBirth: new Date("2015-01-01") },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: year.id } })
  invoiceA = (await db.invoice.create({ data: { schoolId, studentId: student.id, invoiceNo: "INV-W-1", subtotal: 1000, total: 1000, status: "ISSUED" } })).id
  invoiceB = (await db.invoice.create({ data: { schoolId, studentId: student.id, invoiceNo: "INV-W-2", subtotal: 500, total: 500, status: "ISSUED" } })).id
  // A family for the intent flow.
  parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Wallet Parent", phone: "+967-1" } })
  await db.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, isPrimary: true } })
  // The school's wallet list, exactly as the screen saves it.
  await db.setting.create({ data: { key: "finance.wallets", value: JSON.stringify(WALLETS) } })
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("M2 — the wallet list", () => {
  it("parses a stored list and keeps bad rows out", () => {
    const parsed = parseWallets(JSON.stringify([...WALLETS, { id: "w-bad", number: "123" }, "junk"]))
    expect(parsed.map((w) => w.id)).toEqual(["w-live", "w-old"])
    expect(parsed[0].active).toBe(true)
    expect(parseWallets("not json")).toEqual([])
    expect(parseWallets(null)).toEqual([])
  })

  it("compares references without spaces and in one letter case", () => {
    expect(normalizeReference(" TRF-1 ")).toBe("trf-1")
    expect(normalizeReference("trf-1")).toBe(normalizeReference("TRF-1"))
    // A space instead of a hyphen is a different reference, not the same one.
    expect(normalizeReference("trf 1")).toBe("trf1")
    expect(normalizeReference(null)).toBe("")
  })
})

describe("M2 — staff payment by wallet (POST finance)", () => {
  it("books a wallet payment and stores the wallet's name of that day", async () => {
    const res = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 200, method: "WALLET", reference: "JAI-100", walletId: "w-live" }))
    expect(res.status).toBe(201)
    const payment = await db.payment.findFirstOrThrow({ where: { invoiceId: invoiceA, method: "WALLET" } })
    expect(payment.walletName).toBe("Jaibi Wallet")
    expect(payment.reference).toBe("JAI-100")
  })

  it("refuses an inactive, unknown or missing wallet with 422", async () => {
    const inactive = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 50, method: "WALLET", reference: "JAI-101", walletId: "w-old" }))
    expect(inactive.status).toBe(422)
    const unknown = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 50, method: "WALLET", reference: "JAI-102", walletId: "w-nope" }))
    expect(unknown.status).toBe(422)
    const missing = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 50, method: "WALLET", reference: "JAI-103" }))
    expect(missing.status).toBe(422)
    const booked = await db.payment.count({ where: { invoiceId: invoiceA, method: "WALLET" } })
    expect(booked).toBe(1)
  })

  it("refuses a WALLET payment without a reference — staff too", async () => {
    const res = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 50, method: "WALLET", walletId: "w-live" }))
    expect(res.status).toBe(422)
  })

  it("refuses a BANK_TRANSFER without a reference — the fault on main", async () => {
    const res = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 50, method: "BANK_TRANSFER", reference: "" }))
    expect(res.status).toBe(422)
  })

  it("refuses an amount with more than two decimals", async () => {
    const res = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 50.125, method: "CASH" }))
    expect(res.status).toBe(422)
  })
})

describe("M2 — the same reference twice", () => {
  it("books the first transfer, refuses the second with the receipt number, and books again only on purpose", async () => {
    const first = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 100, method: "BANK_TRANSFER", reference: "TRF-1" }))
    expect(first.status).toBe(201)
    const firstRow = await db.payment.findFirstOrThrow({ where: { invoiceId: invoiceA, reference: "TRF-1" } })

    // Same reference, different spacing and letter case — still the same one.
    const second = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 100, method: "BANK_TRANSFER", reference: " TRF-1 " }))
    expect(second.status).toBe(409)
    expect(second.error?.code).toBe("DUPLICATE_REFERENCE")
    expect((second.error?.details as { receiptNo?: string } | undefined)?.receiptNo).toBe(firstRow.receiptNo)

    // The deliberate book-again: one transfer pays for two children.
    const again = await pay(buildPaymentBody({ invoiceId: invoiceB, amount: 100, method: "BANK_TRANSFER", reference: "TRF-1", sameTransfer: true }))
    expect(again.status).toBe(201)

    // The choice is logged — with the receipt number, never the reference.
    const audit = await db.auditLog.findFirst({ where: { action: "PAYMENT_RECORD", entityId: (await db.payment.findFirstOrThrow({ where: { invoiceId: invoiceB, reference: "TRF-1" } })).id } })
    expect(audit).not.toBeNull()
    const meta = JSON.parse(audit!.meta ?? "{}") as { sameTransferOf?: string }
    expect(meta.sameTransferOf).toBe(firstRow.receiptNo)
    expect(audit!.meta).not.toContain("TRF-1")
  })

  it("treats the same reference on another wallet or method as a different transfer", async () => {
    const walletRef = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 100, method: "WALLET", reference: "TRF-1", walletId: "w-live" }))
    expect(walletRef.status).toBe(201)
  })
})

describe("M2 — the family's wallet intent", () => {
  it("accepts a wallet intent without a word about other payments; finance sees the warning beside it", async () => {
    // The family sends money to the school's wallet and files the intent.
    await signInAs("PARENT", parentUserId)
    const intent = await call(intentsPOST, "/x", {
      method: "POST",
      body: buildIntentBody({ invoiceId: invoiceA, amount: 300, method: "WALLET", reference: "JAI-200", walletId: "w-live" }),
    })
    expect(intent.status).toBe(201)
    const intentRow = await db.paymentIntent.findUniqueOrThrow({ where: { id: intent.data.id } })
    expect(intentRow.walletName).toBe("Jaibi Wallet")

    // No booked payment with that reference yet — no warning beside it.
    const before = await call(intentsGET, "/x?status=AWAITING_CONFIRMATION")
    const beforeRow = before.data.items.find((i: { id: string }) => i.id === intent.data.id)
    expect(beforeRow.duplicateReference).toBe(false)

    // Finance books the money against the bank statement — same reference.
    await signInAs("SCHOOL_ADMIN")
    const booked = await pay(buildPaymentBody({ invoiceId: invoiceA, amount: 300, method: "WALLET", reference: "JAI-200", walletId: "w-live" }))
    expect(booked.status).toBe(201)

    // Now the warning shows beside the waiting request.
    const after = await call(intentsGET, "/x?status=AWAITING_CONFIRMATION")
    const afterRow = after.data.items.find((i: { id: string }) => i.id === intent.data.id)
    expect(afterRow.duplicateReference).toBe(true)
    expect(afterRow.walletName).toBe("Jaibi Wallet")

    // A family intent for an INACTIVE wallet is refused with 422.
    const inactive = await call(intentsPOST, "/x", {
      method: "POST",
      body: buildIntentBody({ invoiceId: invoiceA, amount: 10, method: "WALLET", reference: "JAI-201", walletId: "w-old" }),
    })
    expect(inactive.status).toBe(422)
  })

  it("confirming copies the wallet's name onto the payment", async () => {
    await signInAs("PARENT", parentUserId)
    const intent = await call(intentsPOST, "/x", {
      method: "POST",
      body: buildIntentBody({ invoiceId: invoiceB, amount: 150, method: "WALLET", reference: "JAI-300", walletId: "w-live" }),
    })
    expect(intent.status).toBe(201)
    await signInAs("SCHOOL_ADMIN")
    const confirmed = await call(confirmPOST as unknown as (req: Request, ctx: { params: Promise<never> }) => Promise<Response>, "/x", { params: { id: intent.data.id } })
    expect(confirmed.status).toBe(201)
    const payment = await db.payment.findFirstOrThrow({ where: { invoiceId: invoiceB, reference: "JAI-300" } })
    expect(payment.walletName).toBe("Jaibi Wallet")
    expect(payment.method).toBe("WALLET")
  })
})

describe("M2 — card and online stay as they are", () => {
  it("refuses card intents without a real gateway (422, unchanged)", async () => {
    const res = await call(intentsPOST, "/x", {
      method: "POST",
      body: buildIntentBody({ invoiceId: invoiceA, amount: 10, method: "CARD" }),
    })
    expect(res.status).toBe(422)
  })
})
