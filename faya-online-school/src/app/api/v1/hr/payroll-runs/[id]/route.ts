import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { round2 } from "@/lib/payroll"

const patchSchema = z.object({
  action: z.literal("process"),
})

/** Sum gross (basic + allowances) and net from a run's payslips. */
function totalsFrom(rows: { basic: number; allowances: number; net: number }[]) {
  return {
    totalGross: round2(rows.reduce((sum, p) => sum + p.basic + p.allowances, 0)),
    totalNet: round2(rows.reduce((sum, p) => sum + p.net, 0)),
    count: rows.length,
  }
}

/** GET /api/v1/hr/payroll-runs/[id] — run detail with payslips (hr:read). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "hr:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const run = await db.payrollRun.findUnique({
      where: { id },
      include: {
        payslips: {
          include: {
            employee: { select: { fullName: true, fullNameAr: true, employeeNo: true, position: true } },
          },
        },
      },
    })
    if (!run) return fail("NOT_FOUND", "Payroll run not found", 404)

    const payslips = [...run.payslips].sort((a, b) =>
      a.employee.employeeNo.localeCompare(b.employee.employeeNo)
    )

    return ok({
      id: run.id,
      month: run.month,
      status: run.status,
      totalGross: run.totalGross,
      totalNet: run.totalNet,
      processedById: run.processedById,
      payslips: payslips.map((p) => ({
        id: p.id,
        employeeId: p.employeeId,
        basic: p.basic,
        allowances: p.allowances,
        deductions: p.deductions,
        net: p.net,
        employee: {
          fullName: p.employee.fullName,
          fullNameAr: p.employee.fullNameAr,
          employeeNo: p.employee.employeeNo,
          position: p.employee.position,
        },
      })),
    })
  })
}

/** PATCH /api/v1/hr/payroll-runs/[id] — { action: "process" } finalizes the run (hr:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = patchSchema.parse(await req.json())

    const run = await db.payrollRun.findUnique({ where: { id } })
    if (!run) return fail("NOT_FOUND", "Payroll run not found", 404)
    if (run.status === "PROCESSED") {
      return fail("DUPLICATE", "Payroll run has already been processed", 409)
    }

    // The status is changed first, by a write that only one request can win.
    // It holds the run's row, so a payslip saved at the same moment is either
    // already in the totals read below or refused by its own check.
    const totals = await db.$transaction(
      async (tx) => {
        const claimed = await tx.payrollRun.updateMany({
          where: { id, status: { not: "PROCESSED" } },
          data: { status: "PROCESSED", processedById: g.session.sub },
        })
        if (claimed.count !== 1) return { duplicate: true as const }
        const rows = await tx.payslip.findMany({
          where: { payrollRunId: id },
          select: { basic: true, allowances: true, net: true },
        })
        const t = totalsFrom(rows)
        await tx.payrollRun.update({
          where: { id },
          data: { totalGross: t.totalGross, totalNet: t.totalNet },
        })
        return { duplicate: false as const, ...t }
      },
      { maxWait: 10_000, timeout: 30_000 }
    )
    if (totals.duplicate) {
      return fail("DUPLICATE", "Payroll run has already been processed", 409)
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "PayrollRun",
      entityId: id,
      meta: { action: body.action, month: run.month, payslips: totals.count, totalNet: totals.totalNet },
      ip: getClientIp(req),
    })

    return ok({ id, status: "PROCESSED" })
  })
}

/** DELETE /api/v1/hr/payroll-runs/[id] — only while still DRAFT (hr:manage). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const run = await db.payrollRun.findUnique({ where: { id } })
    if (!run) return fail("NOT_FOUND", "Payroll run not found", 404)

    // Task 12: check and delete in ONE step. The read above only maps a
    // missing run to 404; the conditional deleteMany is what holds the row —
    // a run that stops being DRAFT (being processed at the same moment)
    // deletes nothing and answers 409 instead of deleting a processed run.
    const gone = await db.payrollRun.deleteMany({ where: { id, status: "DRAFT" } })
    if (gone.count !== 1) {
      return fail("CONFLICT", "This payroll run is no longer a draft — open it again", 409)
    }

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "PayrollRun",
      entityId: id,
      meta: { month: run.month, status: run.status },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
