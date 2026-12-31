/**
 * S7 — what the review of S5 and S6 found.
 *
 *  - A payment that loses the race at the last step answered "nothing was
 *    booked twice" but left its receipt in the database, because a Prisma
 *    transaction that returns normally is committed. It happens on PostgreSQL,
 *    where requests run side by side. Here the lost race is made on purpose,
 *    so the test says the same on every database.
 *  - A family saw an invoice that still waits for approval in students/[id].
 *  - The student page counted waiting and cancelled invoices as money owed and
 *    gave the principal document buttons that the server refuses.
 *  - An accountant who is also a parent saw every student at risk on the
 *    admin home page.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call, createSchool, OTHER, type TestSchool } from "./helpers/school"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { POST as confirmPOST } from "@/app/api/v1/online-payments/intents/[id]/confirm/route"
import { GET as studentGET } from "@/app/api/v1/students/[id]/route"
import StudentPage from "@/app/admin/students/[id]/page"
import AdminHome from "@/app/admin/page"
import { db } from "@/lib/prisma"

jest.setTimeout(120_000)

let s: TestSchool

beforeAll(async () => {
  createTestDatabase()
  s = await createSchool()
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

afterEach(() => jest.restoreAllMocks())

const newInvoice = (invoiceNo: string, status = "ISSUED") =>
  db.invoice.create({ data: { schoolId: s.schoolId, studentId: s.other.studentId, invoiceNo, subtotal: 100, total: 100, status } })

/** Runs every transaction as usual, but the named update finds its row already changed. */
function loseTheRace(model: "invoice" | "paymentIntent") {
  const real = db.$transaction.bind(db) as (fn: (tx: object) => Promise<unknown>) => Promise<unknown>
  jest.spyOn(db, "$transaction").mockImplementation(((fn: (tx: object) => Promise<unknown>) =>
    real((tx) =>
      fn(
        new Proxy(tx, {
          get: (t, key) =>
            key === model
              ? new Proxy(Reflect.get(t, key) as object, { get: (m, op) => (op === "updateMany" ? async () => ({ count: 0 }) : Reflect.get(m, op)) })
              : Reflect.get(t, key),
        })
      )
    )) as never)
}

/** All text and values inside what a page returns. */
function textOf(node: unknown, seen = new Set<unknown>()): string {
  if (node === null || typeof node !== "object") return `${String(node)}\n`
  if (seen.has(node)) return ""
  seen.add(node)
  return Object.entries(node).filter(([key]) => !key.startsWith("_")).map(([, value]) => textOf(value, seen)).join("")
}

/** The props a page passes to one of its components. */
function propsOf(node: unknown, name: string, seen = new Set<unknown>()): Record<string, unknown> | null {
  if (node === null || typeof node !== "object" || seen.has(node)) return null
  seen.add(node)
  const element = node as { type?: { name?: string }; props?: Record<string, unknown> }
  if (element.type?.name === name) return element.props ?? {}
  for (const [key, value] of Object.entries(node)) {
    const found = key.startsWith("_") ? null : propsOf(value, name, seen)
    if (found) return found
  }
  return null
}

describe("a payment that loses the race leaves nothing behind", () => {
  it("recording a payment: refused, no receipt, invoice unchanged", async () => {
    const invoice = await newInvoice("INV-S7-1")
    await signInAs("ACCOUNTANT")
    loseTheRace("invoice")
    const res = await call(financePOST, "/x", { method: "POST", body: { invoiceId: invoice.id, amount: 100, method: "CASH" } })
    expect([res.status, res.error?.code]).toEqual([409, "CONCURRENT_UPDATE"])
    expect(["receipts left behind", await db.payment.count({ where: { invoiceId: invoice.id } })]).toEqual(["receipts left behind", 0])
  })

  it.each(["invoice", "paymentIntent"] as const)("confirming a payment request, lost at the %s: refused, no receipt, invoice unchanged", async (model) => {
    const invoice = await newInvoice(`INV-S7-${model}`)
    const intent = await db.paymentIntent.create({ data: { schoolId: s.schoolId, invoiceId: invoice.id, amount: 100, method: "BANK_TRANSFER", reference: "S7", status: "AWAITING_CONFIRMATION" } })
    await signInAs("ACCOUNTANT")
    loseTheRace(model)
    const res = await call(confirmPOST, "/x", { method: "POST", params: { id: intent.id } })
    expect(res.status).toBe(409)
    expect(["receipts left behind", await db.payment.count({ where: { invoiceId: invoice.id } })]).toEqual(["receipts left behind", 0])
    const after = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    expect([after.paid, after.status]).toEqual([0, "ISSUED"])
  })

  it("the same payment goes through when nobody else is faster", async () => {
    const invoice = await newInvoice("INV-S7-OK")
    await signInAs("ACCOUNTANT")
    expect((await call(financePOST, "/x", { method: "POST", body: { invoiceId: invoice.id, amount: 100, method: "CASH" } })).status).toBe(201)
    expect(await db.payment.count({ where: { invoiceId: invoice.id } })).toBe(1)
  })
})

describe("an invoice that waits for approval", () => {
  beforeAll(() => newInvoice("INV-S7-WAITING", "DRAFT"))

  it("is not in the family's answer of students/[id]; finance staff see it", async () => {
    const params = { id: s.other.studentId }
    await signInAs("PARENT", s.other.parentUserId)
    const family = await call(studentGET, "/x", { params })
    expect(family.text).toContain("INV-S7-OK")
    expect(["the family sees the waiting invoice", family.text.includes("INV-S7-WAITING")]).toEqual(["the family sees the waiting invoice", false])
    await signInAs("ACCOUNTANT")
    expect((await call(studentGET, "/x", { params })).text).toContain("INV-S7-WAITING")
  })

  it("is not counted as owed on the student page, and neither is a cancelled one", async () => {
    const student = await db.student.create({
      data: { schoolId: s.schoolId, studentNo: "NO-S7", fullName: "Child S7", fullNameAr: "Child S7", gender: "MALE", dateOfBirth: new Date("2018-01-01"), currentClassRoomId: s.classRoomId },
    })
    for (const [invoiceNo, status, total] of [["S7-A", "ISSUED", 111], ["S7-B", "DRAFT", 222], ["S7-C", "CANCELLED", 444]] as const) {
      await db.invoice.create({ data: { schoolId: s.schoolId, studentId: student.id, invoiceNo, subtotal: total, total, status } })
    }
    await signInAs("ACCOUNTANT")
    const text = textOf(await StudentPage({ params: Promise.resolve({ id: student.id }) }))
    expect(text).toContain("S7-B")
    expect(["the total holds all three", text.includes("777")]).toEqual(["the total holds all three", false])
    expect(text).toContain("111")
  })
})

it("the principal reads documents on the student page without the buttons for changing them", async () => {
  const canManage = async (role: string) => {
    await signInAs(role)
    return propsOf(await StudentPage({ params: Promise.resolve({ id: s.other.studentId }) }), "DocumentsPanel")?.canManage
  }
  expect(["PRINCIPAL", await canManage("PRINCIPAL")]).toEqual(["PRINCIPAL", false])
  expect(["SCHOOL_ADMIN", await canManage("SCHOOL_ADMIN")]).toEqual(["SCHOOL_ADMIN", true])
})

it("an accountant who is also a parent gets no list of students at risk on the admin home page", async () => {
  // The early-warning windows roll with the clock (attendance: the last 30
  // days), so the helper's fixed DAY data ages out of them: authored on
  // 2026-12-29 the ABSENT session was in-window and both students scored
  // HIGH (20 + 35); days later only LOW_GRADES (20 points) remains, the
  // level falls to LOW and the panel rightly hides. Anchor the session
  // inside the window before scoring so this test is date-independent.
  await db.attendanceSession.update({ where: { id: s.sessionId }, data: { date: new Date(Date.now() - 5 * 86400000) } })
  await db.gradeRecord.updateMany({ data: { score: 5 } })
  const userId = await signInAs("ACCOUNTANT")
  const parent = await db.role.findUniqueOrThrow({ where: { key: "PARENT" } })
  await db.userRole.create({ data: { userId, roleId: parent.id } })
  await signInAs("ACCOUNTANT", userId)
  expect(["names a student", textOf(await AdminHome()).includes(OTHER)]).toEqual(["names a student", false])
  await signInAs("PRINCIPAL")
  expect(["the principal still sees it", textOf(await AdminHome()).includes(OTHER)]).toEqual(["the principal still sees it", true])
})
