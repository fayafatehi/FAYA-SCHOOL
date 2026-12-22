import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { computeNet, isValidMonth, round2 } from "@/lib/payroll"

const createSchema = z.object({
  month: z
    .string()
    .trim()
    .refine(isValidMonth, "Month must use the format 2026-01"),
  allowancesPercent: z.number().min(0).max(50).default(10),
  deductionsPercent: z.number().min(0).max(50).default(0),
})

/** GET /api/v1/hr/payroll-runs — runs, newest month first (hr:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "hr:read")
    if (isGuardFailure(g)) return g.response

    const rows = await db.payrollRun.findMany({
      orderBy: { month: "desc" },
      include: { _count: { select: { payslips: true } } },
    })

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        month: r.month,
        status: r.status,
        totalGross: r.totalGross,
        totalNet: r.totalNet,
        processedById: r.processedById,
        payslipCount: r._count.payslips,
      })),
    })
  })
}

/**
 * POST /api/v1/hr/payroll-runs — create a DRAFT run and generate one payslip
 * per ACTIVE employee from the stored salary data (hr:manage).
 * Duplicate month per school is rejected via the @@unique([schoolId, month]).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "hr:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const employees = await db.employee.findMany({
      where: { schoolId: school.id, status: "ACTIVE" },
      orderBy: { employeeNo: "asc" },
      select: { id: true, basicSalary: true },
    })

    let totalGross = 0
    let totalNet = 0
    const payslips = employees.map((e) => {
      const basic = e.basicSalary ?? 0
      const allowances = round2((basic * body.allowancesPercent) / 100)
      const deductions = round2((basic * body.deductionsPercent) / 100)
      const net = computeNet(basic, allowances, deductions)
      totalGross += basic + allowances
      totalNet += net
      return {
        employeeId: e.id,
        basic,
        allowances,
        deductions,
        net,
      }
    })

    const run = await db.payrollRun.create({
      data: {
        schoolId: school.id,
        month: body.month,
        status: "DRAFT",
        totalGross: round2(totalGross),
        totalNet: round2(totalNet),
        payslips: { create: payslips },
      },
      include: { _count: { select: { payslips: true } } },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "PayrollRun",
      entityId: run.id,
      meta: { month: body.month, payslips: run._count.payslips, allowancesPercent: body.allowancesPercent, deductionsPercent: body.deductionsPercent },
      ip: getClientIp(req),
    })

    return ok({ id: run.id, payslipCount: run._count.payslips }, 201)
  })
}
