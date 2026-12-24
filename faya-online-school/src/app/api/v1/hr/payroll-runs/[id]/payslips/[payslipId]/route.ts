import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { computeNet, round2 } from "@/lib/payroll"

const patchSchema = z.object({
  allowances: z.number().min(0).optional(),
  deductions: z.number().min(0).optional(),
})

/**
 * PATCH /api/v1/hr/payroll-runs/[id]/payslips/[payslipId] — adjust one payslip's
 * allowances / deductions (hr:manage). Recomputes the net, then refreshes the
 * parent run's totals.
 *
 * The transaction first writes to the run's own row, and only while the run is
 * not processed. That holds the row, so processing the run (or saving another
 * payslip of it) waits its turn on PostgreSQL too, where only reading the
 * status would not stop anyone. A save that comes after Process is refused.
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

    const saved = await db.$transaction(
      async (tx) => {
        const held = await tx.payrollRun.updateMany({ where: { id, status: { not: "PROCESSED" } }, data: { processedById: null } })
        if (held.count !== 1) return null

        // Read again now that the run is held: another save may have changed
        // the other figure of this payslip.
        const current = await tx.payslip.findUniqueOrThrow({ where: { id: payslipId } })
        const allowances = body.allowances ?? current.allowances
        const deductions = body.deductions ?? current.deductions
        const net = computeNet(current.basic, allowances, deductions)
        await tx.payslip.update({ where: { id: payslipId }, data: { allowances, deductions, net } })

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
        return { allowances, deductions, net }
      },
      { maxWait: 10_000, timeout: 30_000 }
    )

    if (!saved) {
      return fail("VALIDATION_ERROR", "Processed payroll runs are locked — payslips cannot be adjusted", 422)
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Payslip",
      entityId: payslipId,
      meta: { payrollRunId: id, employeeId: payslip.employeeId, ...saved },
      ip: getClientIp(req),
    })

    return ok({ id: payslipId, ...saved })
  })
}
