import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { numberTerms, searchNameFilter } from "@/lib/name-search"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { emitWebhook } from "@/lib/webhooks"
import { nextReference, RolledBack, undoable } from "@/lib/seq"
import { moreThanTwoDecimals, round2 } from "@/lib/finance-extras"
import { owedOf, toGiveBackOf, invoiceStatusOf, unchanged, MONEY_TOLERANCE } from "@/lib/invoice-money"
import { invoiceInstalmentView, splitTotal, datesOf, validatePlan, INSTALMENTS_MIN, INSTALMENTS_MAX } from "@/lib/instalments"
import { getWallets, usableWallet, normalizeReference } from "@/lib/wallets"
import type { WalletConfig } from "@/lib/wallets"
import { schoolDayStart } from "@/lib/ai-limits"
import { canReadStudent, studentAccess, studentIdFilter } from "@/lib/student-access"
import { owedInTotal } from "@/lib/finance-totals"
import { closeWaitingRequests, tellRequestsClosed } from "@/lib/payment-requests"

const feeTypeSchema = z.object({
  code: z.string().trim().min(1).max(10).toUpperCase(),
  name: z.string().trim().min(1).max(80),
  nameAr: z.string().trim().min(1).max(80),
  amount: z.number().min(0),
  frequency: z.enum(["ONE_TIME", "MONTHLY", "TERM", "ANNUAL"]).default("ANNUAL"),
})

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const kind = url.searchParams.get("kind") ?? "invoices"

    if (kind === "fee-types") {
      const feeTypes = await db.feeType.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { invoiceItems: true } } } })
      return ok(feeTypes)
    }

    // Families hold finance:read for their own invoices. The school's own
    // income and expenses are for finance staff.
    const access = await studentAccess(g.session, "finance:read")
    if (!access.all && (kind === "expenses" || kind === "summary")) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    if (kind === "expenses") {
      const expenses = await db.expense.findMany({ orderBy: { spentAt: "desc" }, take: 100 })
      return ok(expenses)
    }

    if (kind === "summary") {
      // M3: invoiced minus credited (credit notes take invoices back) and
      // received minus given back (refunds marked as paid leave again).
      const [invoiced, open, paid, givenBack, expenses] = await Promise.all([
        db.invoice.aggregate({ where: { status: { notIn: ["CANCELLED", "DRAFT"] } }, _sum: { total: true, credited: true }, _count: { _all: true } }),
        owedInTotal(),
        db.payment.aggregate({ _sum: { amount: true } }),
        db.refund.aggregate({ where: { status: "PAID" }, _sum: { amount: true } }),
        db.expense.aggregate({ _sum: { amount: true } }),
      ])
      return ok({
        invoicedTotal: round2((invoiced._sum.total ?? 0) - (invoiced._sum.credited ?? 0)),
        paidTotal: round2((paid._sum.amount ?? 0) - (givenBack._sum.amount ?? 0)),
        // What families owe, invoice by invoice. Money that the school still
        // has to give one family never makes another family's debt smaller.
        outstandingTotal: open,
        expensesTotal: expenses._sum.amount ?? 0,
        invoiceCount: invoiced._count._all,
      })
    }

    const p = parseListParams(url)
    const status = url.searchParams.get("status") ?? ""
    const studentId = url.searchParams.get("studentId") ?? ""
    if (studentId && !canReadStudent(access, studentId)) return fail("FORBIDDEN", "Not your child", 403)

    // S5: a DRAFT invoice waits for approval — it is not a real bill yet, so it
    // is in no list and no total. Staff ask for DRAFT rows explicitly (the
    // waiting-for-approval list does); a family never sees a DRAFT at all.
    // OVERDUE is worked out from the due dates, so no row ever stores it.
    const overdueOnly = status === "OVERDUE"
    const draftFree: Prisma.InvoiceWhereInput["status"] = overdueOnly
      ? { notIn: ["DRAFT", "CANCELLED", "PAID"] }
      : access.all
      ? status || { notIn: ["DRAFT"] }
      : status
        ? { equals: status, notIn: ["DRAFT"] }
        : { notIn: ["DRAFT"] }

    // M4: the worked-out instalment fields need the school's time zone — a
    // day begins and ends there.
    const schoolTz = (await db.school.findFirst({ select: { timezone: true } }))?.timezone ?? "Asia/Aden"
    const dayStart = schoolDayStart(new Date(), schoolTz)

    const where: Prisma.InvoiceWhereInput = {
      status: draftFree,
      studentId: studentId || studentIdFilter(access),
      OR: p.search
        ? [
            ...numberTerms(p.search).map((term) => ({ invoiceNo: term })),
            { student: { fullName: { contains: p.search } } },
            ...numberTerms(p.search).map((term) => ({ student: { studentNo: term } })),
            // T1: the folded name search (students route).
            ...(searchNameFilter(p.search) ? [{ student: searchNameFilter(p.search)! }] : []),
          ]
        : undefined,
    }

    if (overdueOnly) {
      const late = await db.invoice.findMany({
        where: { ...where, AND: [{ OR: [{ dueDate: { lt: dayStart } }, { instalments: { some: { dueDate: { lt: dayStart } } } }] }] },
        include: { instalments: true },
      })
      where.id = { in: late.filter((inv) => invoiceInstalmentView(inv, inv.instalments, dayStart).overdueAmount > MONEY_TOLERANCE).map((inv) => inv.id) }
    }

    const [total, rows] = await Promise.all([
      db.invoice.count({ where }),
      db.invoice.findMany({
        where,
        orderBy: { issueDate: "desc" },
        skip: p.skip,
        take: p.take,
        include: {
          student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } },
          payments: { orderBy: { paidAt: "asc" } },
          instalments: { orderBy: { number: "asc" } },
        },
      }),
    ])

    const viewOf = new Map(rows.map((inv) => [inv.id, invoiceInstalmentView(inv, inv.instalments, dayStart)]))
    const view = (inv: (typeof rows)[number]) => viewOf.get(inv.id)!

    return ok({
      meta: listMeta(total, p),
      items: rows.map((inv) => ({
        id: inv.id,
        invoiceNo: inv.invoiceNo,
        studentId: inv.student.id,
        studentName: inv.student.fullName,
        studentNameAr: inv.student.fullNameAr,
        studentNo: inv.student.studentNo,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        status: inv.status,
        subtotal: inv.subtotal,
        discount: inv.discount,
        // S5: why the discount waits for approval — the approver reads it.
        // A staff note, so not for a family.
        discountReason: access.all ? inv.discountReason : null,
        total: inv.total,
        paid: inv.paid,
        // M3: the balance IS the owed amount from the one rule; credited,
        // refunded and toGiveBack are new fields.
        credited: inv.credited,
        refunded: inv.refunded,
        toGiveBack: toGiveBackOf(inv),
        balance: owedOf(inv),
        // M4: the plan and its worked-out fields. The staff list keeps the
        // invoice's own dueDate and sees the next due part beside it.
        instalments: inv.instalments.map((it) => ({ number: it.number, dueDate: it.dueDate, amount: it.amount })),
        planReason: access.all ? inv.planReason : null,
        overdueAmount: view(inv).overdueAmount,
        nextDueDate: view(inv).nextDueDate,
        nextDueAmount: view(inv).nextDueAmount,
        payments: inv.payments.map((pm) => ({
          id: pm.id,
          receiptNo: pm.receiptNo,
          amount: pm.amount,
          method: pm.method,
          paidAt: pm.paidAt,
          reference: pm.reference,
          walletName: pm.walletName,
        })),
      })),
    })
  })
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const kind = url.searchParams.get("kind") ?? ""

    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    if (kind === "fee-types") {
      const body = feeTypeSchema.parse(await req.json())
      const feeType = await db.feeType.create({ data: { schoolId: school.id, ...body } })
      await logAudit({ userId: g.session.sub, action: "CREATE", entity: "FeeType", entityId: feeType.id, meta: { code: body.code }, ip: getClientIp(req) })
      return ok({ id: feeType.id }, 201)
    }

    if (kind === "expenses") {
      const body = z
        .object({
          category: z.enum(["SALARIES", "UTILITIES", "SUPPLIES", "MAINTENANCE", "OTHER"]),
          description: z.string().trim().min(2).max(200),
          amount: z.number().min(0),
          spentAt: z.string().optional(),
        })
        .parse(await req.json())
      const expense = await db.expense.create({
        data: { schoolId: school.id, category: body.category, description: body.description, amount: body.amount, spentAt: body.spentAt ? new Date(body.spentAt) : new Date(), approvedById: g.session.sub },
      })
      await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Expense", entityId: expense.id, meta: { amount: body.amount }, ip: getClientIp(req) })
      return ok({ id: expense.id }, 201)
    }

    if (kind === "invoice") {
      const body = z
        .object({
          studentId: z.string(),
          dueDate: z.string().optional().or(z.literal("")),
          discount: z.number().min(0).default(0),
          // S5: a discount must carry a reason — the approver reads it before
          // deciding, and the pair is stored on the invoice.
          discountReason: z.string().trim().max(500).optional().or(z.literal("")),
          notes: z.string().trim().max(500).optional().or(z.literal("")),
          // M1: the school year the invoice bills. The form sends the active
          // year and may send none — the server checks that a sent year exists.
          academicYearId: z.string().optional().or(z.literal("")),
          // M4: split the new invoice into instalments right away.
          instalments: z
            .object({
              count: z.number().int().min(INSTALMENTS_MIN).max(INSTALMENTS_MAX),
              firstDueDate: z.string().optional(),
              intervalDays: z.number().int().min(1).max(365).optional(),
              dueDates: z.array(z.string().min(1)).max(INSTALMENTS_MAX).optional(),
            })
            .optional(),
          items: z
            .array(
              z.object({
                feeTypeId: z.string().optional().or(z.literal("")),
                description: z.string().trim().min(1).max(160),
                quantity: z.number().int().min(1).default(1),
                unitAmount: z.number().min(0),
              })
            )
            .min(1),
        })
        .parse(await req.json())

      const student = await db.student.findUnique({ where: { id: body.studentId } })
      if (!student) return fail("NOT_FOUND", "Student not found", 404)

      // Money rule: an amount never carries more than two decimals.
      if (moreThanTwoDecimals(body.discount) || body.items.some((it) => moreThanTwoDecimals(it.unitAmount))) {
        return fail("VALIDATION_ERROR", "Amounts carry at most two decimals", 422)
      }

      // M1: an empty year is allowed — such an invoice then counts for the
      // year its issueDate falls in. A sent year must exist.
      let academicYearId: string | null = null
      if (body.academicYearId) {
        const year = await db.academicYear.findUnique({ where: { id: body.academicYearId } })
        if (!year) return fail("VALIDATION_ERROR", "School year not found", 422)
        academicYearId = year.id
      }

      const subtotal = body.items.reduce((sum, it) => sum + it.quantity * it.unitAmount, 0)
      // S5: a discount can never be more than the sum of the lines.
      if (body.discount > subtotal + 0.001) {
        return fail("VALIDATION_ERROR", "Discount exceeds the invoice lines", 422)
      }
      // S5: nobody grants a discount alone. A discounted invoice is saved as
      // DRAFT ("waiting for approval") and somebody else with finance:approve
      // turns it into ISSUED or CANCELLED (finance/invoices/[id]). An invoice
      // without a discount is ISSUED at once, as before.
      const wantsDiscount = body.discount > 0
      if (wantsDiscount && !body.discountReason) {
        return fail("VALIDATION_ERROR", "A discount needs a reason for the approver", 422)
      }
      const total = Math.max(0, subtotal - body.discount)

      // M1: the invoice number is counted INSIDE the transaction and the
      // create reruns through nextReference on a number collision — two
      // hand-written invoices at the same moment can no longer compute the
      // same number and die on the unique column (fee generation already
      // works this way).
      // M4: the plan is validated before the create — the parts must sum to
      // exactly the total and the dates must go up.
      let planRows: { number: number; dueDate: Date; amount: number }[] = []
      if (body.instalments) {
        const dates = datesOf(body.instalments)
        if (typeof dates === "string") return fail("VALIDATION_ERROR", dates, 422)
        const parts = splitTotal(total, body.instalments.count)
        const rowsPlan = parts.map((amount, i) => ({ amount, dueDate: dates[i] }))
        const problem = validatePlan(rowsPlan, total)
        if (problem) return fail("VALIDATION_ERROR", problem, 422)
        planRows = rowsPlan.map((r, i) => ({ number: i + 1, dueDate: r.dueDate, amount: r.amount }))
      }

      const invoice = await nextReference(() =>
        db.$transaction(async (tx) => {
          const seq = await tx.invoice.count()
          const invoiceNo = `INV-${new Date().getFullYear()}-${String(seq + 1).padStart(4, "0")}`
          return tx.invoice.create({
            data: {
              schoolId: school.id,
              studentId: body.studentId,
              invoiceNo,
              issueDate: new Date(),
              dueDate: body.dueDate ? new Date(body.dueDate) : null,
              status: wantsDiscount ? "DRAFT" : invoiceStatusOf({ total, paid: 0, credited: 0, refunded: 0 }),
              subtotal,
              discount: body.discount,
              total,
              discountReason: wantsDiscount ? body.discountReason : null,
              createdById: g.session.sub,
              notes: body.notes || null,
              academicYearId,
              items: {
                create: body.items.map((it) => ({
                  feeTypeId: it.feeTypeId || null,
                  description: it.description,
                  quantity: it.quantity,
                  unitAmount: it.unitAmount,
                  amount: it.quantity * it.unitAmount,
                })),
              },
              instalments: planRows.length
                ? {
                    create: planRows.map((r) => ({ number: r.number, dueDate: r.dueDate, amount: r.amount })),
                  }
                : undefined,
            },
          })
        })
      )

      await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Invoice", entityId: invoice.id, meta: { invoiceNo: invoice.invoiceNo, total, waitingApproval: wantsDiscount }, ip: getClientIp(req) })
      return ok({ id: invoice.id, invoiceNo: invoice.invoiceNo, total, status: invoice.status }, 201)
    }

    // ---------------------------------------------------------------- payment
    const body = z
      .object({
        invoiceId: z.string(),
        amount: z.number().min(0.01),
        method: z.enum(["CASH", "BANK_TRANSFER", "CARD", "ONLINE", "WALLET"]).default("CASH"),
        reference: z.string().trim().max(80).optional().or(z.literal("")),
        // M2: which school wallet the money was sent to (method WALLET only).
        walletId: z.string().trim().optional().or(z.literal("")),
        // M2: one transfer often pays for two children — after the 409, staff
        // may book the same reference again on purpose.
        sameTransfer: z.boolean().optional(),
        note: z.string().trim().max(300).optional().or(z.literal("")),
      })
      .parse(await req.json())

    // Money rule: an amount never carries more than two decimals.
    if (moreThanTwoDecimals(body.amount)) {
      return fail("VALIDATION_ERROR", "Amounts carry at most two decimals", 422)
    }
    // M2: a reference is required for WALLET and BANK_TRANSFER — staff too.
    if ((body.method === "WALLET" || body.method === "BANK_TRANSFER") && (body.reference ?? "").length < 3) {
      return fail("VALIDATION_ERROR", "A reference is required for wallet and bank-transfer payments", 422)
    }

    // M2: the wallet must exist and be active — the server decides, never the
    // browser's word about the wallet.
    let wallet: WalletConfig | null = null
    if (body.method === "WALLET") {
      const wallets = await getWallets()
      wallet = usableWallet(wallets, body.walletId)
      if (!wallet) return fail("VALIDATION_ERROR", "Choose an active wallet for a wallet payment", 422)
    }

    // S5: a click counts once. The invoice is re-read INSIDE the transaction
    // and the change happens only if its paid amount and status are still the
    // same as at that read — two clicks or two people can never book the same
    // money twice, and the total paid never passes the invoice. nextReference
    // (as fee-structures/generate does) retries the whole transaction when the
    // receipt number collides, regenerating it from current data.
    type PaymentOutcome =
      | { ok: true; id: string; receiptNo: string; invoiceStatus: string; invoiceNo: string; schoolId: string; sameTransferOf: string | null; studentId: string; closedRequests: number }
      | { ok: false; code: string; message: string; status: number; details?: unknown }
    const result = await undoable(() => nextReference(async (): Promise<PaymentOutcome> => {
      return db.$transaction(async (tx): Promise<PaymentOutcome> => {
        const invoice = await tx.invoice.findUnique({ where: { id: body.invoiceId } })
        if (!invoice) return { ok: false, code: "NOT_FOUND", message: "Invoice not found", status: 404 }
        // S5: a DRAFT takes no payment — it is not a real bill yet.
        if (invoice.status === "DRAFT") return { ok: false, code: "DRAFT_INVOICE", message: "A draft invoice waits for approval and takes no payment", status: 409 }
        if (["PAID", "CANCELLED"].includes(invoice.status)) {
          return { ok: false, code: "ALREADY_SETTLED", message: "Invoice already settled", status: 409 }
        }
        // M3: what the family owes follows the ONE rule — credit notes and
        // money given back join the arithmetic.
        const owed = owedOf(invoice)
        if (body.amount > owed + 0.001) {
          return { ok: false, code: "OVER_PAYMENT", message: "Payment exceeds remaining balance", status: 422 }
        }

        // M2: the same reference twice is refused — compared without spaces
        // and in one letter case, within the same method and wallet. Staff
        // may go on with sameTransfer (one transfer often pays for two
        // children); the choice is logged after the transaction commits.
        let sameTransferOf: string | null = null
        if (body.reference) {
          const candidates = await tx.payment.findMany({
            where: { method: body.method, walletName: wallet ? wallet.name : null },
            select: { receiptNo: true, reference: true },
          })
          const norm = normalizeReference(body.reference)
          const dup = candidates.find((p) => normalizeReference(p.reference) === norm)
          if (dup && !body.sameTransfer) {
            // The reference itself never reaches the message or the log.
            return { ok: false, code: "DUPLICATE_REFERENCE", message: "Another payment already carries this reference — book it again only when one transfer really pays for two children.", status: 409, details: { receiptNo: dup.receiptNo } }
          }
          if (dup) sameTransferOf = dup.receiptNo
        }

        const receiptCount = await tx.payment.count()
        const receiptNo = `RCP-${new Date().getFullYear()}-${String(receiptCount + 1).padStart(4, "0")}`
        const newPaid = round2(invoice.paid + body.amount)

        const payment = await tx.payment.create({
          data: {
            invoiceId: invoice.id,
            receiptNo,
            amount: body.amount,
            method: body.method,
            reference: body.reference || null,
            // M2: the wallet's name exactly as it is today; the list can
            // change later.
            walletName: wallet?.name ?? null,
            receivedById: g.session.sub,
            note: body.note || null,
          },
        })

        const status = invoiceStatusOf({ ...invoice, paid: newPaid })
        // Move the invoice only if nobody has touched it since the read above;
        // on a loss the caller gets a clear answer and no second receipt.
        const moved = await tx.invoice.updateMany({
          where: unchanged(invoice),
          data: { paid: newPaid, status },
        })
        if (moved.count === 0) {
          // Thrown, not returned: the receipt created above must be undone.
          throw new RolledBack<PaymentOutcome>({ ok: false, code: "CONCURRENT_UPDATE", message: "The invoice changed at the same moment — nothing was booked twice. Open the invoice and try again.", status: 409 })
        }
        // M3: a settled invoice no longer needs the family's waiting payment
        // requests. They close in the same transaction.
        const closedRequests = status === "PAID" ? await closeWaitingRequests(tx, invoice.id) : 0
        return { ok: true, id: payment.id, receiptNo, invoiceStatus: status, invoiceNo: invoice.invoiceNo, schoolId: invoice.schoolId, sameTransferOf, studentId: invoice.studentId, closedRequests }
      })
    }))

    if (!result.ok) return fail(result.code, result.message, result.status, result.details)

    // Non-fatal: emitWebhook contains its own errors (never breaks the response).
    await emitWebhook(result.schoolId, "payment.recorded", { receiptNo: result.receiptNo, amount: body.amount, invoiceId: body.invoiceId })

    if (result.closedRequests > 0) {
      await tellRequestsClosed({ studentId: result.studentId, invoiceNo: result.invoiceNo, documentNo: result.receiptNo, cancelled: false })
    }

    await logAudit({
      userId: g.session.sub,
      action: "PAYMENT_RECORD",
      entity: "Payment",
      entityId: result.id,
      meta: { invoiceNo: result.invoiceNo, amount: body.amount, method: body.method, receiptNo: result.receiptNo, walletName: wallet?.name ?? undefined, sameTransferOf: result.sameTransferOf ?? undefined },
      ip: getClientIp(req),
    })

    return ok({ id: result.id, receiptNo: result.receiptNo, invoiceStatus: result.invoiceStatus }, 201)
  })
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response
    const url = new URL(req.url)
    const id = url.searchParams.get("id")
    const kind = url.searchParams.get("kind") ?? ""

    if (kind === "fee-types" && id) {
      const ft = await db.feeType.findUnique({ where: { id }, include: { _count: { select: { invoiceItems: true } } } })
      if (!ft) return fail("NOT_FOUND", "Fee type not found", 404)
      if (ft._count.invoiceItems > 0) {
        await db.feeType.update({ where: { id }, data: { isActive: false } })
      } else {
        await db.feeType.delete({ where: { id } })
      }
      await logAudit({ userId: g.session.sub, action: "DELETE", entity: "FeeType", entityId: id, ip: getClientIp(req) })
      return ok({ id })
    }

    if (kind === "expenses" && id) {
      await db.expense.delete({ where: { id } })
      await logAudit({ userId: g.session.sub, action: "DELETE", entity: "Expense", entityId: id, ip: getClientIp(req) })
      return ok({ id })
    }

    return fail("VALIDATION_ERROR", "id and kind required", 422)
  })
}
