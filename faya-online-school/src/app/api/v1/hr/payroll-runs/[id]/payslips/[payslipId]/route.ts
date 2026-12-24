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
 *
 * R7: the run's status is re-checked and the payslip saved in ONE transaction
 * (with the run totals refreshed inside it) — a payslip can no longer be
 * saved while the run is being processed on another request: whichever
 * transaction runs first wins cleanly, and a save that would land on a
 * PROCESSED run is refused.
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

    const allowances = body.allowances ?? payslip.allowances
    const deductions = body.deductions ?? payslip.deductions
    const net = computeNet(payslip.basic, allowances, deductions)

    // One transaction: status re-check → payslip save → totals refresh.
    const outcome = await db.$transaction(
      async (tx) => {
        const run = await tx.payrollRun.findUnique({ where: { id }, select: { status: true } })
        if (!run) return { code: "NOT_FOUND" as const }
        if (isPayrollRunLocked(run.status)) return { code: "LOCKED" as const }

        await tx.payslip.update({
          where: { id: payslipId },
          data: { allowances, deductions, net },
        })

        const rows = await tx.payslip.findMany({
          where: { payrollRunId: id },
          select: { basic: true, allowances: true, net: true },
        })
        await tx.payrollRun.update({
          where: { id },
          data: {
            totalGross: round2(rows.reduce((sum, p) => sum + p.basic + p.allowances, 0)),
            totalNet: round2(rows.reduce((sum, p) => sum + p.net, 0)),
          },
        })
        return { code: "OK" as const }
      },
      { maxWait: 10_000, timeout: 30_000 }
    )

    if (outcome.code === "NOT_FOUND") return fail("NOT_FOUND", "Payroll run not found", 404)
    if (outcome.code === "LOCKED") {
      return fail("VALIDATION_ERROR", "Processed payroll runs are locked — payslips cannot be adjusted", 422)
    }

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
