import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { computeNet, round2, isPayrollRunLocked } from "@/lib/payroll"

const patchSchema = z.object({
  allowances: z.number().min(0).optional(),
  deductions: z.number().min(0).optional(),
})

/**
 * PATCH /api/v1/hr/payroll-runs/[id]/payslips/[payslipId] — adjust one payslip's
 * allowances / deductions (hr:manage). Recomputes the net, then refreshes the
 * parent run's totals.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; payslipId: string }> }) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response
    const { id, payslipId } = await ctx.params
    const body = patchSchema.parse(await req.json())

    const payslip = await db.payslip.findUnique({ where: { id: payslipId } })
    if (!payslip || payslip.payrollRunId !== id) {
      return fail("NOT_FOUND", "Payslip not found", 404)
    }

    // Fix task 2: a processed run's payslips are locked.
    const run = await db.payrollRun.findUnique({ where: { id }, select: { status: true } })
    if (!run) return fail("NOT_FOUND", "Payroll run not found", 404)
    if (isPayrollRunLocked(run.status)) {
      return fail("VALIDATION_ERROR", "Processed payroll runs are locked — payslips cannot be adjusted", 422)
    }

    const allowances = body.allowances ?? payslip.allowances
    const deductions = body.deductions ?? payslip.deductions
    const net = computeNet(payslip.basic, allowances, deductions)

    await db.payslip.update({
      where: { id: payslipId },
      data: { allowances, deductions, net },
    })

    const payslips = await db.payslip.findMany({
      where: { payrollRunId: id },
      select: { basic: true, allowances: true, net: true },
    })
    await db.payrollRun.update({
      where: { id },
      data: {
        totalGross: round2(payslips.reduce((sum, p) => sum + p.basic + p.allowances, 0)),
        totalNet: round2(payslips.reduce((sum, p) => sum + p.net, 0)),
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Payslip",
      entityId: payslipId,
      meta: { payrollRunId: id, employeeId: payslip.employeeId, allowances, deductions, net },
      ip: getClientIp(req),
    })

    return ok({ id: payslipId, allowances, deductions, net })
  })
}
