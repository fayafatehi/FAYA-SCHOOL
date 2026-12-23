import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { emitWebhook } from "@/lib/webhooks"
import { getStudentScope, getParentChildren } from "@/lib/portal"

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

    if (kind === "expenses") {
      const expenses = await db.expense.findMany({ orderBy: { spentAt: "desc" }, take: 100 })
      return ok(expenses)
    }

    if (kind === "summary") {
      const [invoiced, paid, expenses] = await Promise.all([
        db.invoice.aggregate({ where: { status: { notIn: ["CANCELLED", "DRAFT"] } }, _sum: { total: true }, _count: { _all: true } }),
        db.payment.aggregate({ _sum: { amount: true } }),
        db.expense.aggregate({ _sum: { amount: true } }),
      ])
      return ok({
        invoicedTotal: invoiced._sum.total ?? 0,
        paidTotal: paid._sum.amount ?? 0,
        expensesTotal: expenses._sum.amount ?? 0,
        invoiceCount: invoiced._count._all,
      })
    }

    const p = parseListParams(url)
    const status = url.searchParams.get("status") ?? ""
    const studentId = url.searchParams.get("studentId") ?? ""

    // Portal scoping (Phase 8 fix): STUDENT/PARENT callers see only invoices
    // of their own student / children, even though they hold finance:read.
    // Staff roles with finance:read are admin-family and stay unrestricted.
    let portalStudentIds: string[] | null = null
    if (g.session.roles.includes("STUDENT") || g.session.roles.includes("PARENT")) {
      const ids: string[] = []
      if (g.session.roles.includes("STUDENT")) {
        const scope = await getStudentScope(g.session.sub)
        if (scope) ids.push(scope.studentId)
      }
      if (g.session.roles.includes("PARENT")) {
        const children = await getParentChildren(g.session.sub)
        ids.push(...children.map((c) => c.studentId))
      }
      portalStudentIds = ids
      if (portalStudentIds.length === 0) {
        return ok({ meta: listMeta(0, p), items: [] })
      }
    }

    const where = {
      status: status || undefined,
      ...(portalStudentIds ? { studentId: { in: portalStudentIds } } : { studentId: studentId || undefined }),
      OR: p.search ? [{ invoiceNo: { contains: p.search } }, { student: { fullName: { contains: p.search } } }, { student: { studentNo: { contains: p.search } } }] : undefined,
    }

    const [total, rows] = await Promise.all([
      db.invoice.count({ where }),
      db.invoice.findMany({
        where,
        orderBy: { issueDate: "desc" },
        skip: p.skip,
        take: p.take,
        include: { student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } }, payments: { orderBy: { paidAt: "asc" } } },
      }),
    ])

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
        total: inv.total,
        paid: inv.paid,
        balance: inv.total - inv.paid,
        payments: inv.payments.map((pm) => ({
          id: pm.id,
          receiptNo: pm.receiptNo,
          amount: pm.amount,
          method: pm.method,
          paidAt: pm.paidAt,
          reference: pm.reference,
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
          notes: z.string().trim().max(500).optional().or(z.literal("")),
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

      const subtotal = body.items.reduce((sum, it) => sum + it.quantity * it.unitAmount, 0)
      const total = Math.max(0, subtotal - body.discount)
      const count = await db.invoice.count()
      const invoiceNo = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`

      const invoice = await db.invoice.create({
        data: {
          schoolId: school.id,
          studentId: body.studentId,
          invoiceNo,
          issueDate: new Date(),
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
          status: "ISSUED",
          subtotal,
          discount: body.discount,
          total,
          createdById: g.session.sub,
          notes: body.notes || null,
          items: {
            create: body.items.map((it) => ({
              feeTypeId: it.feeTypeId || null,
              description: it.description,
              quantity: it.quantity,
              unitAmount: it.unitAmount,
              amount: it.quantity * it.unitAmount,
            })),
          },
        },
      })

      await logAudit({ userId: g.session.sub, action: "CREATE", entity: "Invoice", entityId: invoice.id, meta: { invoiceNo, total }, ip: getClientIp(req) })
      return ok({ id: invoice.id, invoiceNo, total }, 201)
    }

    // ---------------------------------------------------------------- payment
    const body = z
      .object({
        invoiceId: z.string(),
        amount: z.number().min(0.01),
        method: z.enum(["CASH", "BANK_TRANSFER", "CARD", "ONLINE"]).default("CASH"),
        reference: z.string().trim().max(80).optional().or(z.literal("")),
        note: z.string().trim().max(300).optional().or(z.literal("")),
      })
      .parse(await req.json())

    const invoice = await db.invoice.findUnique({ where: { id: body.invoiceId }, include: { payments: true } })
    if (!invoice) return fail("NOT_FOUND", "Invoice not found", 404)
    if (["PAID", "CANCELLED"].includes(invoice.status)) {
      return fail("ALREADY_SETTLED", "Invoice already settled", 409)
    }
    const balance = invoice.total - invoice.paid
    if (body.amount > balance + 0.001) {
      return fail("OVER_PAYMENT", "Payment exceeds remaining balance", 422)
    }

    const receiptCount = await db.payment.count()
    const receiptNo = `RCP-${new Date().getFullYear()}-${String(receiptCount + 1).padStart(4, "0")}`
    const newPaid = invoice.paid + body.amount

    const payment = await db.payment.create({
      data: {
        invoiceId: invoice.id,
        receiptNo,
        amount: body.amount,
        method: body.method,
        reference: body.reference || null,
        receivedById: g.session.sub,
        note: body.note || null,
      },
    })

    const status = newPaid >= invoice.total - 0.001 ? "PAID" : invoice.status === "ISSUED" ? "PARTIALLY_PAID" : invoice.status
    await db.invoice.update({ where: { id: invoice.id }, data: { paid: newPaid, status } })

    // Non-fatal: emitWebhook contains its own errors (never breaks the response).
    await emitWebhook(invoice.schoolId, "payment.recorded", { receiptNo, amount: body.amount, invoiceId: invoice.id })

    await logAudit({
      userId: g.session.sub,
      action: "PAYMENT_RECORD",
      entity: "Payment",
      entityId: payment.id,
      meta: { invoiceNo: invoice.invoiceNo, amount: body.amount, method: body.method, receiptNo },
      ip: getClientIp(req),
    })

    return ok({ id: payment.id, receiptNo, invoiceStatus: status }, 201)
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
