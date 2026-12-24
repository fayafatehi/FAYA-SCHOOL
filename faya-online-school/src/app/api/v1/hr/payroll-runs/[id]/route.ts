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

    // R7: the totals recompute and the status flip happen in ONE transaction,
    // so a payslip adjusted concurrently is either fully included in the
    // processed totals or refused by its own transactional status re-check —
    // never half-applied.
    const totals = await db.$transaction(
      async (tx) => {
        const current = await tx.payrollRun.findUnique({ where: { id }, select: { status: true } })
        if (current?.status === "PROCESSED") {
          return { duplicate: true as const }
        }
        const rows = await tx.payslip.findMany({
          where: { payrollRunId: id },
          select: { basic: true, allowances: true, net: true },
        })
        const t = totalsFrom(rows)
        await tx.payrollRun.update({
          where: { id },
          data: {
            status: "PROCESSED",
            processedById: g.session.sub,
            totalGross: t.totalGross,
            totalNet: t.totalNet,
          },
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
    if (run.status !== "DRAFT") {
      return fail("VALIDATION_ERROR", "Processed runs cannot be deleted", 422)
    }

    await db.payrollRun.delete({ where: { id } })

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
