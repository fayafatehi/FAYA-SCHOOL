// M3: credit notes. A wrong invoice comes back through a credit note —
// finance:manage asks, somebody else with finance:approve decides (PATCH
// finance/credit-notes/[id]). The rule for what is owed lives in
// src/lib/invoice-money.ts; at the decision the invoice is read again in the
// same transaction and all APPROVED credit notes never pass its total.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { moreThanTwoDecimals, round2 } from "@/lib/finance-extras"
import { owedOf, toGiveBackOf } from "@/lib/invoice-money"
import { studentAccess, studentIdFilter } from "@/lib/student-access"

const createSchema = z.object({
  invoiceId: z.string().min(1),
  // Empty with cancelAll: the note takes everything not credited yet.
  amount: z.number().positive().optional(),
  cancelAll: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500),
})

/** GET /api/v1/finance/credit-notes?status — staff see all, families their own APPROVED ones. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response

    const access = await studentAccess(g.session, "finance:read")
    const url = new URL(req.url)
    const status = url.searchParams.get("status") ?? ""

    const rows = await db.creditNote.findMany({
      // A family sees only APPROVED notes — one that waits or was refused is
      // staff business (S5's DRAFT rule, applied to credit notes).
      where: {
        status: access.all ? status || undefined : "APPROVED",
        invoice: { studentId: studentIdFilter(access) },
      },
      orderBy: { createdAt: "desc" },
      include: {
        invoice: { select: { invoiceNo: true, total: true, paid: true, credited: true, refunded: true, status: true, student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } } } },
        requested: { select: { fullName: true } },
        decided: { select: { fullName: true } },
      },
    })

    return ok({
      items: rows.map((c) => ({
        id: c.id,
        creditNo: c.creditNo,
        invoiceId: c.invoiceId,
        invoiceNo: c.invoice.invoiceNo,
        studentId: c.invoice.student.id,
        studentName: c.invoice.student.fullName,
        studentNameAr: c.invoice.student.fullNameAr,
        studentNo: c.invoice.student.studentNo,
        amount: c.amount,
        // Why, and who: staff notes. A family never gets them.
        ...(access.all ? { reason: c.reason, requestedBy: c.requested?.fullName ?? null, decidedBy: c.decided?.fullName ?? null } : {}),
        status: c.status,
        createdAt: c.createdAt,
        decidedAt: c.decidedAt,
        // What the invoice looks like under the rule today.
        owed: owedOf(c.invoice),
        toGiveBack: toGiveBackOf(c.invoice),
      })),
    })
  })
}

/** POST /api/v1/finance/credit-notes — ask for a credit note (PENDING). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())

    const invoice = await db.invoice.findUnique({ where: { id: body.invoiceId } })
    if (!invoice) return fail("NOT_FOUND", "Invoice not found", 404)
    // A DRAFT waits for its own approval — its credit note waits too. A
    // CANCELLED invoice has nothing left to credit.
    if (invoice.status === "DRAFT") return fail("VALIDATION_ERROR", "A draft invoice waits for its own approval", 422)
    if (invoice.status === "CANCELLED") return fail("VALIDATION_ERROR", "The invoice is already cancelled", 422)

    // "Cancel this invoice" = everything not credited yet, worked out by the
    // server — never by the browser.
    const creditable = round2(invoice.total - invoice.credited)
    const amount = body.cancelAll ? creditable : round2(body.amount ?? 0)
    if (amount <= 0) return fail("VALIDATION_ERROR", "Nothing left to credit on this invoice", 422)
    if (moreThanTwoDecimals(amount) || moreThanTwoDecimals(body.amount ?? 0)) {
      return fail("VALIDATION_ERROR", "Amounts carry at most two decimals", 422)
    }
    if (amount > creditable + 0.001) {
      return fail("VALIDATION_ERROR", "The credit note passes what is not credited yet", 422)
    }

    const created = await nextReference(async () => {
      return db.$transaction(async (tx) => {
        const seq = await tx.creditNote.count()
        const creditNo = `CRN-${new Date().getFullYear()}-${String(seq + 1).padStart(4, "0")}`
        return tx.creditNote.create({
          data: {
            schoolId: invoice.schoolId,
            invoiceId: invoice.id,
            creditNo,
            amount,
            reason: body.reason,
            status: "PENDING",
            requestedById: g.session.sub,
          },
        })
      })
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "CreditNote",
      entityId: created.id,
      meta: { creditNo: created.creditNo, invoiceNo: invoice.invoiceNo, amount },
      ip: getClientIp(req),
    })

    return ok({ id: created.id, creditNo: created.creditNo, amount, status: created.status }, 201)
  })
}
