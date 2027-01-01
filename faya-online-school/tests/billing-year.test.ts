/**
 * M1 — nobody is billed twice: a student is already billed for a fee type
 * when a non-cancelled invoice with that fee type carries the year's
 * academicYearId (or no year and an issueDate inside the year, last day
 * included). An invoice of ANOTHER year never counts, so next year's fees
 * can go out early and this year's still bill.
 *
 * Faults this pins (tried on main): pressing generate twice before the year
 * starts or after it ends billed everyone twice — the issue date of the
 * second press's invoices fell outside the year window, so the read saw
 * nothing. Six hand-written invoices at the same moment gave one 201 and
 * five 500s: the invoice number was counted outside any retry.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call } from "./helpers/school"
import { POST as generatePOST } from "@/app/api/v1/finance/fee-structures/generate/route"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { buildInvoiceBody } from "@/lib/finance-forms"

jest.setTimeout(240_000)

const DAY = 24 * 60 * 60_000
const now = () => Date.now()
/** Today at 00:00 local, the way an academic-year boundary is stored. */
const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0))

let schoolId = ""
let gradeId = ""
let tuiId = ""
let uniId = ""
const studentIds: string[] = []

async function makeYear(name: string, start: Date, end: Date, withStudents: boolean) {
  const year = await db.academicYear.create({ data: { schoolId, name, nameAr: name, startDate: start, endDate: end, isActive: false } })
  if (withStudents) {
    const room = await db.classRoom.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: gradeId, name: `R-${name}`, nameAr: `R-${name}` } })
    for (const studentId of studentIds) {
      await db.enrollment.create({ data: { studentId, classRoomId: room.id, academicYearId: year.id, status: "ACTIVE" } })
    }
    await db.feeStructure.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: gradeId, feeTypeId: tuiId, amount: 1000, isActive: true } })
  }
  return year
}

async function generateTwice(yearId: string) {
  const first = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } })
  const second = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: yearId, gradeLevelId: gradeId } })
  return { first, second }
}

/** Live (non-cancelled) invoices of one student, optionally of one year. */
function liveInvoices(studentId: string, yearId?: string | null) {
  return db.invoice.findMany({
    where: { studentId, status: { not: "CANCELLED" }, ...(yearId === undefined ? {} : yearId === null ? { academicYearId: null } : { academicYearId: yearId }) },
    include: { items: true },
    orderBy: { createdAt: "asc" },
  })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Billing year school", nameAr: "Billing year school", code: "BY" } })
  schoolId = school.id
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G1", nameAr: "G1", level: 1 } })
  gradeId = grade.id
  const tui = await db.feeType.create({ data: { schoolId, code: "TUI", name: "Tuition", nameAr: "Tuition", amount: 1000 } })
  tuiId = tui.id
  const uni = await db.feeType.create({ data: { schoolId, code: "UNI", name: "Uniform", nameAr: "Uniform", amount: 250 } })
  uniId = uni.id
  for (const tag of ["A", "B", "C"]) {
    const student = await db.student.create({
      data: { schoolId, studentNo: `NO-${tag}`, fullName: `Student ${tag}`, fullNameAr: `Student ${tag}`, gender: "MALE", dateOfBirth: new Date("2015-01-01T00:00:00") },
    })
    studentIds.push(student.id)
  }
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("M1 — two presses around the year's edges bill once", () => {
  it("two presses BEFORE the year starts: one invoice for each student", async () => {
    const year = await makeYear("before", new Date(now() + 1 * DAY), new Date(now() + 300 * DAY), true)
    const { first, second } = await generateTwice(year.id)
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(first.data.invoices).toBe(3)
    expect(second.data.invoices).toBe(0)
    expect(second.data.skipped).toHaveLength(3)
    for (const s of studentIds) {
      const list = await liveInvoices(s, year.id)
      expect(list).toHaveLength(1)
      expect(list[0].items).toHaveLength(1)
      expect(list[0].academicYearId).toBe(year.id)
    }
  })

  it("two presses ON the first day: one invoice for each student", async () => {
    const year = await makeYear("firstday", startOfToday(), new Date(now() + 300 * DAY), true)
    const { first, second } = await generateTwice(year.id)
    expect(first.status).toBe(201)
    expect(second.data.invoices).toBe(0)
    for (const s of studentIds) expect(await liveInvoices(s, year.id)).toHaveLength(1)
  })

  it("two presses in the MIDDLE: one invoice for each student", async () => {
    const year = await makeYear("middle", new Date(now() - 200 * DAY), new Date(now() + 100 * DAY), true)
    const { second } = await generateTwice(year.id)
    expect(second.data.invoices).toBe(0)
    for (const s of studentIds) expect(await liveInvoices(s, year.id)).toHaveLength(1)
  })

  it("two presses ON the last day: one invoice for each student", async () => {
    const year = await makeYear("lastday", new Date(now() - 300 * DAY), startOfToday(), true)
    const { second } = await generateTwice(year.id)
    expect(second.data.invoices).toBe(0)
    for (const s of studentIds) expect(await liveInvoices(s, year.id)).toHaveLength(1)
  })

  it("two presses AFTER the year ended: one invoice for each student (the double-billing fault)", async () => {
    const year = await makeYear("after", new Date(now() - 300 * DAY), new Date(now() - 1 * DAY), true)
    const { first, second } = await generateTwice(year.id)
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(second.data.invoices).toBe(0)
    expect(second.data.skipped).toHaveLength(3)
    for (const s of studentIds) expect(await liveInvoices(s, year.id)).toHaveLength(1)
  })
})

describe("M1 — concurrency and cross-year", () => {
  it("three presses at once bill each student once", async () => {
    const year = await makeYear("once", new Date(now() - 200 * DAY), new Date(now() + 100 * DAY), true)
    const results = await Promise.all([
      call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } }),
      call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } }),
      call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } }),
    ])
    for (const r of results) expect(r.status).toBe(201)
    expect(results.reduce((sum, r) => sum + (r.data?.invoices ?? 0), 0)).toBe(3)
    for (const s of studentIds) expect(await liveInvoices(s, year.id)).toHaveLength(1)
    const numbers = (await db.invoice.findMany({ where: { academicYearId: year.id } })).map((i) => i.invoiceNo)
    expect(new Set(numbers).size).toBe(3)
  })

  it("next year's fees sent early, then this year's: both bill once", async () => {
    const thisYear = await makeYear("thisyear", new Date(now() - 200 * DAY), new Date(now() + 100 * DAY), true)
    const nextYear = await makeYear("nextyear", new Date(now() + 30 * DAY), new Date(now() + 400 * DAY), true)
    const early = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: nextYear.id, gradeLevelId: gradeId } })
    expect(early.status).toBe(201)
    expect(early.data.invoices).toBe(3)
    // The next-year invoices do NOT cover this year's fee: every student is
    // billed for this year too.
    const nowThis = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: thisYear.id, gradeLevelId: gradeId } })
    expect(nowThis.status).toBe(201)
    expect(nowThis.data.invoices).toBe(3)
    for (const s of studentIds) {
      expect(await liveInvoices(s, nextYear.id)).toHaveLength(1)
      expect(await liveInvoices(s, thisYear.id)).toHaveLength(1)
    }
  })
})

describe("M1 — what counts as already billed", () => {
  it("a CANCELLED invoice is billed again", async () => {
    const year = await makeYear("cancelled", new Date(now() - 200 * DAY), new Date(now() + 100 * DAY), true)
    await db.invoice.create({
      data: {
        schoolId,
        studentId: studentIds[0],
        invoiceNo: "INV-CANCELLED-1",
        issueDate: new Date(now() - 10 * DAY),
        status: "CANCELLED",
        subtotal: 1000,
        total: 1000,
        paid: 0,
        academicYearId: year.id,
        items: { create: { feeTypeId: tuiId, description: "Tuition", quantity: 1, unitAmount: 1000, amount: 1000 } },
      },
    })
    const res = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } })
    expect(res.status).toBe(201)
    expect(res.data.invoices).toBe(3) // the cancelled invoice covered nobody
    const live = await liveInvoices(studentIds[0], year.id)
    expect(live).toHaveLength(1)
    expect(live[0].invoiceNo).not.toBe("INV-CANCELLED-1")
  })

  it("a NEW fee type is the only one added", async () => {
    const year = await makeYear("newfee", new Date(now() - 200 * DAY), new Date(now() + 100 * DAY), true)
    await call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } })
    await db.feeStructure.create({ data: { schoolId, academicYearId: year.id, gradeLevelId: gradeId, feeTypeId: uniId, amount: 250, isActive: true } })
    const res = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } })
    expect(res.status).toBe(201)
    expect(res.data.invoices).toBe(3)
    for (const s of studentIds) {
      const list = await liveInvoices(s, year.id)
      expect(list).toHaveLength(2) // tuition (first press) + uniform (second)
      const uniform = list.find((i) => i.items.some((it) => it.feeTypeId === uniId))
      expect(uniform?.items).toHaveLength(1)
      expect(uniform?.items[0].feeTypeId).toBe(uniId)
    }
  })

  it("an invoice of ANOTHER year never counts (old-style invoice without a year, outside the window)", async () => {
    const year = await makeYear("otheryear", new Date(now() + 1 * DAY), new Date(now() + 300 * DAY), true)
    // A hand-written invoice WITHOUT a year, issued today — outside the year
    // that only starts tomorrow. It must not cover next year's fee.
    await db.invoice.create({
      data: {
        schoolId,
        studentId: studentIds[1],
        invoiceNo: "INV-OTHERYEAR-1",
        issueDate: new Date(),
        status: "ISSUED",
        subtotal: 1000,
        total: 1000,
        paid: 0,
        items: { create: { feeTypeId: tuiId, description: "Tuition", quantity: 1, unitAmount: 1000, amount: 1000 } },
      },
    })
    const res = await call(generatePOST, "/x", { method: "POST", body: { academicYearId: year.id, gradeLevelId: gradeId } })
    expect(res.status).toBe(201)
    expect(res.data.invoices).toBe(3)
  })
})

describe("M1 — hand-written invoices", () => {
  const line = { description: "One line", quantity: 1, unitAmount: 500, feeTypeId: "" }

  it("carries the school year it was given, or none", async () => {
    const year = await makeYear("handyear", new Date(now() - 200 * DAY), new Date(now() + 100 * DAY), false)
    const withYear = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: buildInvoiceBody({ studentId: studentIds[0], dueDate: "", discount: 0, discountReason: "", academicYearId: year.id, items: [line] }),
    })
    expect(withYear.status).toBe(201)
    const row = await db.invoice.findUniqueOrThrow({ where: { id: withYear.data.id } })
    expect(row.academicYearId).toBe(year.id)

    const withoutYear = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: buildInvoiceBody({ studentId: studentIds[1], dueDate: "", discount: 0, discountReason: "", academicYearId: "", items: [line] }),
    })
    expect(withoutYear.status).toBe(201)
    const plain = await db.invoice.findUniqueOrThrow({ where: { id: withoutYear.data.id } })
    expect(plain.academicYearId).toBeNull()
  })

  it("refuses a school year that does not exist", async () => {
    const res = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: buildInvoiceBody({ studentId: studentIds[0], dueDate: "", discount: 0, discountReason: "", academicYearId: "no-such-year", items: [line] }),
    })
    expect(res.status).toBe(422)
  })

  it("refuses an amount with more than two decimals", async () => {
    const res = await call(financePOST, "/x?kind=invoice", {
      method: "POST",
      body: buildInvoiceBody({ studentId: studentIds[0], dueDate: "", discount: 0, discountReason: "", academicYearId: "", items: [{ ...line, unitAmount: 33.333 }] }),
    })
    expect(res.status).toBe(422)
  })

  it("six hand-written invoices at the same moment all save with distinct numbers", async () => {
    const results = await Promise.all(
      studentIds.concat(studentIds).map((studentId) =>
        call(financePOST, "/x?kind=invoice", {
          method: "POST",
          body: buildInvoiceBody({ studentId, dueDate: "", discount: 0, discountReason: "", academicYearId: "", items: [line] }),
        })
      )
    )
    // On the faulted code the numbers collided outside any retry: one 201 and
    // five 500s. Every request now answers cleanly.
    for (const r of results) expect(r.status).toBe(201)
    const numbers = []
    for (const r of results) numbers.push(r.data.invoiceNo)
    expect(new Set(numbers).size).toBe(6)
    const rows = await db.invoice.findMany({ where: { invoiceNo: { in: numbers } } })
    expect(rows).toHaveLength(6)
  })
})
