import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { PATCH as payslipPATCH } from "@/app/api/v1/hr/payroll-runs/[id]/payslips/[payslipId]/route"
import { DELETE as runDELETE, PATCH as runPATCH } from "@/app/api/v1/hr/payroll-runs/[id]/route"

// Review finding R7: the payslip save checks the run's status and writes in
// ONE step with the totals refresh, and the process action flips the status
// and computes its totals in one transaction too. A payslip adjusted while
// the run is being processed is therefore either fully included in the
// processed totals or refused — never half-applied.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")

let runId: string
let payslipId: string
let raceEmployeeId: string

beforeAll(async () => {
  createTestDatabase()
  await db.school.create({ data: { id: "school", name: "Pay school", nameAr: "Pay school", code: "P" } })
  const employee = await db.employee.create({
    data: { schoolId: "school", employeeNo: "E9", fullName: "Staff Member", position: "Teacher", hireDate: DAY, isTeacher: true },
  })
  const run = await db.payrollRun.create({
    data: { schoolId: "school", month: "2026-12", status: "DRAFT", totalGross: 0, totalNet: 0 },
  })
  runId = run.id
  const payslip = await db.payslip.create({
    data: { payrollRunId: run.id, employeeId: employee.id, basic: 1000, allowances: 100, deductions: 0, net: 1100 },
  })
  payslipId = payslip.id
  raceEmployeeId = employee.id
  await signInAs("SCHOOL_ADMIN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

const editPayslip = (allowances: number) =>
  call(payslipPATCH, "/x", { method: "PATCH", body: { allowances }, params: { id: runId, payslipId } })
const processRun = () => call(runPATCH, "/x", { method: "PATCH", body: { action: "process" }, params: { id: runId } })

it("a payslip saved while the run is being processed is refused or fully included", async () => {
  for (let round = 0; round < 30; round++) {
    // Reset to a DRAFT run with known figures before each race.
    await db.payrollRun.update({ where: { id: runId }, data: { status: "DRAFT", totalGross: 1100, totalNet: 1100 } })
    await db.payslip.update({ where: { id: payslipId }, data: { allowances: 100, deductions: 0, net: 1100 } })

    const [edit, processed] = await Promise.all([editPayslip(600), processRun()])

    const run = await db.payrollRun.findUniqueOrThrow({ where: { id: runId } })
    const payslip = await db.payslip.findUniqueOrThrow({ where: { id: payslipId } })
    expect(run.status).toBe("PROCESSED")

    if (edit.status === 200) {
      // The save won the race: the processed totals include it, exactly.
      expect(processed.status).toBe(200)
      expect(payslip.allowances).toBe(600)
      expect(payslip.net).toBe(1600)
      expect(run.totalGross).toBe(1600)
      expect(run.totalNet).toBe(1600)
    } else {
      // The save lost the race: it was refused, and the totals keep the
      // figures the run was processed with.
      expect(edit.status).toBe(422)
      expect(payslip.allowances).toBe(100)
      expect(run.totalGross).toBe(1100)
      expect(run.totalNet).toBe(1100)
    }
  }
})

it("a processed run still refuses direct edits, and re-processing answers 409", async () => {
  expect((await processRun()).status).toBe(409)
  expect((await editPayslip(700)).status).toBe(422)
})

it("two people changing one payslip at the same moment keep both changes", async () => {
  for (let round = 0; round < 10; round++) {
    await db.payrollRun.update({ where: { id: runId }, data: { status: "DRAFT", totalGross: 1100, totalNet: 1100 } })
    await db.payslip.update({ where: { id: payslipId }, data: { allowances: 100, deductions: 0, net: 1100 } })
    const deduct = call(payslipPATCH, "/x", { method: "PATCH", body: { deductions: 50 }, params: { id: runId, payslipId } })
    const results = await Promise.all([editPayslip(600), deduct])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    const payslip = await db.payslip.findUniqueOrThrow({ where: { id: payslipId } })
    expect([payslip.allowances, payslip.deductions, payslip.net]).toEqual([600, 50, 1550])
    expect((await db.payrollRun.findUniqueOrThrow({ where: { id: runId } })).totalNet).toBe(1550)
  }
})

// Task 12: deleting a run and processing it race on the run's row. The
// delete now holds the row itself (conditional deleteMany where the status is
// still DRAFT), so a run being processed can no longer be deleted.

/** Recreate the run and its payslip (the delete cascades the payslip away). */
async function resetRun(status: "DRAFT" | "PROCESSED") {
  await db.payrollRun.upsert({
    where: { id: runId },
    create: { id: runId, schoolId: "school", month: "2026-12", status, totalGross: 1100, totalNet: 1100 },
    update: { status, totalGross: 1100, totalNet: 1100 },
  })
  await db.payslip.upsert({
    where: { id: payslipId },
    create: { id: payslipId, payrollRunId: runId, employeeId: raceEmployeeId, basic: 1000, allowances: 100, deductions: 0, net: 1100 },
    update: { allowances: 100, deductions: 0, net: 1100 },
  })
}

it("a run being processed cannot be deleted at the same moment", async () => {
  for (let round = 0; round < 10; round++) {
    await resetRun("DRAFT")

    const [deleted, processed] = await Promise.all([
      call(runDELETE, "/x", { method: "DELETE", params: { id: runId } }),
      processRun(),
    ])

    if (deleted.status === 200) {
      // The delete won: the run (and its payslip) are gone, and there is
      // nothing to process.
      expect(await db.payrollRun.findUnique({ where: { id: runId } })).toBeNull()
      // The process read the run before the delete (404) or its claim inside
      // the transaction found no row (409) — never a successful process.
      expect([404, 409]).toContain(processed.status)
    } else {
      // The process won: the run is processed and the delete answers 409.
      expect(deleted.status).toBe(409)
      expect(processed.status).toBe(200)
      expect((await db.payrollRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe("PROCESSED")
    }
  }
})

it("a processed run refuses deletion with 409, a draft run deletes fine", async () => {
  await resetRun("DRAFT")
  expect((await processRun()).status).toBe(200)
  expect((await call(runDELETE, "/x", { method: "DELETE", params: { id: runId } })).status).toBe(409)
  await db.payrollRun.update({ where: { id: runId }, data: { status: "DRAFT" } })
  expect((await call(runDELETE, "/x", { method: "DELETE", params: { id: runId } })).status).toBe(200)
  expect(await db.payrollRun.findUnique({ where: { id: runId } })).toBeNull()
})
