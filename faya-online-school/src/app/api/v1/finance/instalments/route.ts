// M4: instalment plans. finance:manage splits ONE open invoice, a NEW
// hand-written invoice (the invoice POST carries the plan) or a WHOLE fee
// generation — the same number of parts and the same dates for everyone.
// A plan can be replaced while the invoice is open; the reason is required
// and the choice is logged (the reason's words never enter the log). The
// owed amount never changes: the parts always sum to exactly the total.
import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { splitTotal, planDates, validatePlan, INSTALMENTS_MIN, INSTALMENTS_MAX } from "@/lib/instalments"

const planSchema = z.object({
  count: z.number().int().min(INSTALMENTS_MIN).max(INSTALMENTS_MAX),
  firstDueDate: z.string().min(1),
  intervalDays: z.number().int().min(1).max(365).default(30),
  reason: z.string().trim().min(3).max(500),
})

const bodySchema = z.union([
  planSchema.extend({ invoiceId: z.string().min(1) }),
  planSchema.extend({ academicYearId: z.string().min(1), gradeLevelId: z.string().min(1) }),
])

/** POST /api/v1/finance/instalments — split one open invoice or a whole generation. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = bodySchema.parse(await req.json())
    const firstDue = new Date(body.firstDueDate)
    if (isNaN(firstDue.getTime())) return fail("VALIDATION_ERROR", "Invalid firstDueDate", 422)

    // One generation: every open invoice of this year + grade carries the
    // same plan — generation writes the year on the invoice and its notes
    // hold "<year name> · <grade name>".
    const where: Prisma.InvoiceWhereInput =
      "invoiceId" in body
        ? { id: body.invoiceId, status: { notIn: ["CANCELLED", "PAID", "DRAFT"] } }
        : {
            academicYearId: body.academicYearId,
            notes: { contains: " · " },
            status: { notIn: ["CANCELLED", "PAID", "DRAFT"] },
          }

    const invoices = await db.invoice.findMany({ where, select: { id: true, invoiceNo: true, total: true, notes: true, academicYearId: true } })
    if (invoices.length === 0) return fail("NOT_FOUND", "No open invoice to split", 404)

    if (!("invoiceId" in body)) {
      // A whole generation splits cleanly only when the grade's name really
      // matches the notes ("<year> · <grade>") — otherwise "contains" would
      // sweep unrelated invoices.
      const grade = await db.gradeLevel.findUnique({ where: { id: body.gradeLevelId } })
      const year = await db.academicYear.findUnique({ where: { id: body.academicYearId } })
      if (!grade || !year) return fail("VALIDATION_ERROR", "Grade or school year not found", 422)
      const marker = `${year.name} · ${grade.name}`
      const matched = invoices.filter((inv) => inv.notes === marker)
      if (matched.length === 0) return fail("NOT_FOUND", "No open invoice of this generation to split", 404)
      invoices.splice(0, invoices.length, ...matched)
    }

    // Every invoice gets the same shape: whole numbers, the last part takes
    // the rest, dates go up. Each invoice's own total decides its parts.
    const results: { invoiceNo: string; parts: number }[] = []
    for (const inv of invoices) {
      const parts = splitTotal(inv.total, body.count)
      const dates = planDates(body.count, firstDue, body.intervalDays)
      const rows = parts.map((amount, i) => ({ amount, dueDate: dates[i] }))
      const problem = validatePlan(rows, inv.total)
      if (problem) return fail("VALIDATION_ERROR", problem, 422)

      await db.$transaction(async (tx) => {
        await tx.instalment.deleteMany({ where: { invoiceId: inv.id } })
        await tx.instalment.createMany({
          data: rows.map((r, i) => ({ invoiceId: inv.id, number: i + 1, dueDate: r.dueDate, amount: r.amount })),
        })
      })
      results.push({ invoiceNo: inv.invoiceNo, parts: body.count })
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Instalment",
      entityId: null,
      meta: { invoices: results.length, parts: body.count, intervalDays: body.intervalDays, replaced: true, generation: "invoiceId" in body ? undefined : true },
      ip: getClientIp(req),
    })

    return ok({ invoices: results }, 201)
  })
}
