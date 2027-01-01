/**
 * M4 — instalments with their own due dates. The parts sum to exactly the
 * invoice's total (whole numbers, the last takes the rest, dates go up);
 * what is PAID of a part is never stored — net paid fills the oldest part
 * first and credit notes take away from the last part backwards; the owed
 * never changes when a plan is replaced; the family's dueDate is the oldest
 * OPEN part; reminders go by instalment with overdue as their own choice.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { DAY, call } from "./helpers/school"
import { POST as financePOST } from "@/app/api/v1/finance/route"
import { GET as financeGET } from "@/app/api/v1/finance/route"
import { POST as instalmentsPOST } from "@/app/api/v1/finance/instalments/route"
import { GET as portalFeesGET } from "@/app/api/v1/portal/fees/route"
import { GET as remindersGET } from "@/app/api/v1/reminders/route"
import { POST as notesPOST } from "@/app/api/v1/finance/credit-notes/route"
import { PATCH as notePATCH } from "@/app/api/v1/finance/credit-notes/[id]/route"
import { buildPaymentBody } from "@/lib/finance-forms"
import { instalmentStates, splitTotal, planDates, validatePlan, invoiceInstalmentView } from "@/lib/instalments"
import { schoolDayStart } from "@/lib/ai-limits"

jest.setTimeout(240_000)

let schoolId = ""
let gradeId = ""
let yearId = ""
let adminId = ""
let admin2Id = ""
let parentUserId = ""
let studentAId = ""
let studentBId = ""

async function sign(roleKey: string, userId: string) {
  await signInAs(roleKey, userId)
}

async function makeInvoice(no: string, total: number, studentId: string, dueDate?: Date) {
  return db.invoice.create({ data: { schoolId, studentId, invoiceNo: no, subtotal: total, total, status: "ISSUED", dueDate } })
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Plan school", nameAr: "Plan school", code: "P", timezone: "Asia/Aden" } })
  schoolId = school.id
  const year = await db.academicYear.create({ data: { schoolId, name: "Y", nameAr: "Y", startDate: new Date(Date.now() - 200 * 86400000), endDate: new Date(Date.now() + 100 * 86400000), isActive: true } })
  yearId = year.id
  const grade = await db.gradeLevel.create({ data: { schoolId, name: "G", nameAr: "G", level: 1 } })
  gradeId = grade.id
  const room = await db.classRoom.create({ data: { schoolId, academicYearId: yearId, gradeLevelId: gradeId, name: "1A", nameAr: "1A" } })
  const studentUserId = await signInAs("STUDENT")
  const studentA = await db.student.create({ data: { schoolId, userId: studentUserId, studentNo: "NO-P1", fullName: "Plan Child A", fullNameAr: "Plan Child A", gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
  studentAId = studentA.id
  await db.enrollment.create({ data: { studentId: studentAId, classRoomId: room.id, academicYearId: yearId } })
  const studentBUserId = await signInAs("STUDENT")
  const studentB = await db.student.create({ data: { schoolId, userId: studentBUserId, studentNo: "NO-P2", fullName: "Plan Child B", fullNameAr: "Plan Child B", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id } })
  studentBId = studentB.id
  await db.enrollment.create({ data: { studentId: studentBId, classRoomId: room.id, academicYearId: yearId } })
  parentUserId = await signInAs("PARENT")
  const guardian = await db.guardian.create({ data: { userId: parentUserId, fullName: "Plan Parent", phone: "+967-2" } })
  await db.studentGuardian.create({ data: { studentId: studentAId, guardianId: guardian.id, isPrimary: true } })
  const blockedGuardian = await db.guardian.create({ data: { fullName: "Blocked Plan Parent", phone: "+967-3" } })
  await db.studentGuardian.create({ data: { studentId: studentAId, guardianId: blockedGuardian.id, accessBlocked: true } })
  await signInAs("SCHOOL_ADMIN")
  admin2Id = await signInAs("SCHOOL_ADMIN")
  adminId = await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("M4 — the pure plan maths", () => {
  it("100000 in 3 parts: whole numbers and the last takes the rest", () => {
    expect(splitTotal(100000, 3)).toEqual([33333, 33333, 33334])
    const dates = planDates(3, new Date("2027-01-01T00:00:00Z"))
    expect(dates[1].getTime()).toBe(dates[0].getTime() + 30 * 86400000)
    expect(dates[2].getTime()).toBe(dates[1].getTime() + 30 * 86400000)
    expect(validatePlan([33333, 33333, 33334].map((amount, i) => ({ amount, dueDate: dates[i] })), 100000)).toBeNull()
    expect(validatePlan([1, 1].map((amount, i) => ({ amount, dueDate: dates[i] })), 100000)).toContain("sum")
    expect(validatePlan([1, 2, 3].map((amount, i) => ({ amount, dueDate: dates[2 - i] })), 6)).toContain("go up")
    expect(validatePlan([{ amount: 6, dueDate: dates[0] }], 6)).toContain("2 to 12")
  })

  it("a payment covering one and a half fills the oldest first; the credit note takes from the last backwards", () => {
    const invoice = { total: 100000, paid: 50000, credited: 2000, refunded: 0 }
    const plan = splitTotal(100000, 3).map((amount, i) => ({ number: i + 1, dueDate: planDates(3, new Date("2027-01-01T00:00:00Z"))[i], amount }))
    const states = instalmentStates(invoice, plan)
    // Part 1: fully paid (33333). Part 2: half paid (16667 of 33333, 16666 open).
    // The credit note (2000) came off the LAST part: 33334 − 2000 = 31334.
    expect(states[0].paidAmount).toBe(33333)
    expect(states[0].openAmount).toBe(0)
    expect(states[1].paidAmount).toBe(16667)
    expect(states[1].openAmount).toBe(16666)
    expect(states[2].effectiveAmount).toBe(31334)
    expect(states[2].openAmount).toBe(31334)
    // The open parts sum to what the family still owes: effective 98000
    // minus the 50000 already paid.
    const openSum = states.reduce((s, st) => s + st.openAmount, 0)
    expect(openSum).toBe(48000)
  })

  it("a day around midnight in Aden decides overdue", () => {
    const now = new Date("2027-01-05T12:00:00Z") // 15:00 in Aden (UTC+3)
    const dayStart = schoolDayStart(now, "Asia/Aden")
    // 05T00:00 Aden wall clock == 04T21:00Z.
    expect(dayStart.toISOString()).toBe("2027-01-04T21:00:00.000Z")
    const invoice = { total: 300, paid: 0, credited: 0, refunded: 0 }
    const plan = [
      { number: 1, dueDate: new Date(dayStart.getTime() - 60_000), amount: 100 }, // yesterday in Aden
      { number: 2, dueDate: dayStart, amount: 100 }, // today begins — not overdue yet
      { number: 3, dueDate: new Date(dayStart.getTime() + 30 * 86400000), amount: 100 },
    ]
    const view = invoiceInstalmentView(invoice, plan, dayStart)
    expect(view.overdueAmount).toBe(100)
    // The "next" part is the OLDEST OPEN one — here the part that just fell
    // overdue: it is what the family is asked to pay first.
    expect(view.nextDueDate?.getTime()).toBe(plan[0].dueDate.getTime())
    expect(view.nextDueAmount).toBe(100)
  })
})

describe("M4 — splitting through the API", () => {
  it("splits 100000 in 3 parts; a payment of one and a half lands on the parts; the plan is replaceable and the owed never changes", async () => {
    const invoice = await makeInvoice("INV-PL-1", 100000, studentAId)
    await sign("SCHOOL_ADMIN", adminId)
    const split = await call(instalmentsPOST, "/x", {
      method: "POST",
      body: { invoiceId: invoice.id, count: 3, firstDueDate: new Date(Date.now() + 10 * 86400000).toISOString(), intervalDays: 30, reason: "Family asked for instalments" },
    })
    expect(split.status).toBe(201)
    const plan = await db.instalment.findMany({ where: { invoiceId: invoice.id }, orderBy: { number: "asc" } })
    expect(plan.map((p) => p.amount)).toEqual([33333, 33333, 33334])
    expect(new Set(plan.map((p) => `${p.invoiceId}-${p.number}`)).size).toBe(3)

    // A payment covering one and a half.
    await pay(invoice.id, 50000)
    // A credit note on top.
    const note = await call(notesPOST, "/x", { method: "POST", body: { invoiceId: invoice.id, amount: 2000, reason: "Small correction" } })
    expect(note.status).toBe(201)
    await sign("SCHOOL_ADMIN", admin2Id)
    expect((await call(notePATCH, "/x", { method: "PATCH", params: { id: note.data.id }, body: { status: "APPROVED" } })).status).toBe(200)

    await sign("SCHOOL_ADMIN", adminId)
    const list = await call(financeGET, "/x?pageSize=100")
    const row = list.data.items.find((i: { id: string }) => i.id === invoice.id)
    expect(row.instalments).toHaveLength(3)
    expect(row.overdueAmount).toBe(0)
    expect(row.nextDueAmount).toBe(16666)

    // Replacing the plan: 2 parts now, same owed.
    const owedBefore = row.balance
    const replace = await call(instalmentsPOST, "/x", {
      method: "POST",
      body: { invoiceId: invoice.id, count: 2, firstDueDate: new Date(Date.now() + 20 * 86400000).toISOString(), intervalDays: 40, reason: "Family changed their mind" },
    })
    expect(replace.status).toBe(201)
    const replaced = await db.instalment.findMany({ where: { invoiceId: invoice.id }, orderBy: { number: "asc" } })
    expect(replaced).toHaveLength(2)
    expect(replaced.reduce((s, p) => s + p.amount, 0)).toBe(100000)
    const after = await call(financeGET, "/x?pageSize=100")
    const rowAfter = after.data.items.find((i: { id: string }) => i.id === invoice.id)
    expect(rowAfter.balance).toBe(owedBefore)
    // The replacement is logged with the choice (never the reason's words).
    const audit = await db.auditLog.findFirst({ where: { entity: "Instalment", action: "CREATE" }, orderBy: { createdAt: "desc" } })
    expect(audit).not.toBeNull()
    expect(audit!.meta).not.toContain("changed their mind")
  })

  it("a whole fee generation gives every invoice the same parts and dates", async () => {
    // Two students with generated-style invoices of the same grade and year.
    const invA = await makeInvoice("INV-PL-2", 2000, studentAId, new Date())
    const invB = await makeInvoice("INV-PL-3", 2000, studentBId, new Date())
    await db.invoice.update({ where: { id: invA.id }, data: { notes: "Y · G", academicYearId: yearId } })
    await db.invoice.update({ where: { id: invB.id }, data: { notes: "Y · G", academicYearId: yearId } })
    const firstDue = new Date(Date.now() + 15 * 86400000).toISOString()
    const split = await call(instalmentsPOST, "/x", {
      method: "POST",
      body: { academicYearId: yearId, gradeLevelId: gradeId, count: 2, firstDueDate: firstDue, intervalDays: 30, reason: "The whole grade pays in two parts" },
    })
    expect(split.status).toBe(201)
    expect(split.data.invoices).toHaveLength(2)
    for (const inv of [invA, invB]) {
      const plan = await db.instalment.findMany({ where: { invoiceId: inv.id }, orderBy: { number: "asc" } })
      expect(plan.map((p) => p.amount)).toEqual([1000, 1000])
    }
    const datesA = await db.instalment.findMany({ where: { invoiceId: invA.id }, orderBy: { number: "asc" } })
    const datesB = await db.instalment.findMany({ where: { invoiceId: invB.id }, orderBy: { number: "asc" } })
    expect(datesA.map((p) => p.dueDate.toISOString())).toEqual(datesB.map((p) => p.dueDate.toISOString()))
  })
})

describe("M4 — the family's view", () => {
  it("dueDate is the oldest OPEN instalment; the plan shows; a blocked guardian hears nothing", async () => {
    const invoice = await makeInvoice("INV-PL-4", 600, studentAId, new Date(Date.now() + 100 * 86400000))
    // Parts: the first one already PAST (overdue), the second open, the third far away.
    await db.instalment.createMany({
      data: [
        { invoiceId: invoice.id, number: 1, dueDate: new Date(Date.now() - 5 * 86400000), amount: 200 },
        { invoiceId: invoice.id, number: 2, dueDate: new Date(Date.now() + 10 * 86400000), amount: 200 },
        { invoiceId: invoice.id, number: 3, dueDate: new Date(Date.now() + 40 * 86400000), amount: 200 },
      ],
    })
    await sign("PARENT", parentUserId)
    const fees = await call(portalFeesGET, `/x?studentId=${studentAId}`)
    const row = fees.data.invoices.find((i: { id: string }) => i.id === invoice.id)
    // The family's dueDate is the OLDEST OPEN part — the overdue one here
    // (it still holds money), never the invoice's own far date.
    const plan = await db.instalment.findMany({ where: { invoiceId: invoice.id }, orderBy: { number: "asc" } })
    expect(new Date(row.dueDate).getTime()).toBe(plan[0].dueDate.getTime())
    expect(row.instalments).toHaveLength(3)
    expect(row.overdueAmount).toBe(200)
    expect(row.nextDueAmount).toBe(200)

    // Reminders by instalment: the overdue choice targets the first part of
    // THIS invoice — and the blocked guardian of student A is never a
    // target; their unblocked co-guardian is.
    await sign("SCHOOL_ADMIN", adminId)
    const { POST: remindersPOST } = await import("@/app/api/v1/reminders/route")
    const preview = await call(remindersPOST, "/x", { method: "POST", body: { kind: "FEES_OVERDUE", daysAhead: 20, dryRun: true } })
    expect(preview.status).toBe(200)
    // Student A's overdue part (200) and any other overdue rows of the
    // school — but every previewed name is an unblocked guardian.
    expect(preview.data.targets).toBeGreaterThanOrEqual(1)
    for (const s of preview.data.sample) expect(s.name).not.toBe("Blocked Plan Parent")
    const kinds = await call(remindersGET, "/x?daysAhead=20")
    const overdueKinds = kinds.data.kinds.find((k: { kind: string }) => k.kind === "FEES_OVERDUE")
    expect(overdueKinds.withContact).toBe(preview.data.withContact)
  })
})

async function pay(invoiceId: string, amount: number) {
  return call(financePOST, "/x", { method: "POST", body: buildPaymentBody({ invoiceId, amount, method: "CASH" }) })
}
