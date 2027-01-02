// Payment intents (P8-06): portal users submit a manual transfer / bank
// transfer / card intent against one of their invoices; the finance office
// confirms (records the Payment) or rejects it.
// Statuses: PENDING | AWAITING_CONFIRMATION | COMPLETED | FAILED | CANCELLED.
import { z } from "zod"
import { Prisma } from "@prisma/client"
import { PORTAL_ADMIN_ROLES } from "@/lib/portal"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle, parseListParams, listMeta } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentAccess } from "@/lib/student-access"
import { isRealGatewayConnected } from "@/lib/finance-extras"
import { getWallets, usableWallet, normalizeReference } from "@/lib/wallets"
import { owedOf } from "@/lib/invoice-money"
import type { WalletConfig } from "@/lib/wallets"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set<string>(PORTAL_ADMIN_ROLES)

const GATEWAY_SETTINGS_KEY = "finance.gateway"
// Intents that still reserve part of the invoice's remaining due.
const ACTIVE_INTENT_STATUSES = ["PENDING", "AWAITING_CONFIRMATION"]

const createSchema = z
  .object({
    invoiceId: z.string().min(1),
    amount: z.number().positive(),
    method: z.enum(["MANUAL", "BANK_TRANSFER", "CARD", "WALLET"]),
    reference: z.string().trim().min(3).max(60).optional().or(z.literal("")),
    // M2: which school wallet the money was sent to (method WALLET only).
    walletId: z.string().trim().optional().or(z.literal("")),
  })
  .refine((b) => b.method !== "BANK_TRANSFER" || (b.reference ?? "").length >= 3, {
    message: "Reference is required for bank transfers",
    path: ["reference"],
  })
  .refine((b) => b.method !== "WALLET" || (b.reference ?? "").length >= 3, {
    message: "Reference is required for wallet transfers",
    path: ["reference"],
  })

/**
 * Permission gate with portal fallback (same shape as /api/v1/courses):
 * when "finance:manage" denies but the caller is a STUDENT, PARENT or
 * admin-family user, the route proceeds with portal scoping.
 */
async function portalAccess(req: Request, permission: string) {
  const g = await guard(req, permission)
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  const roles = s.session.roles
  if (!roles.includes("STUDENT") && !roles.includes("PARENT") && !roles.some((r) => ADMIN_ROLES.has(r))) {
    return { ok: false as const, response: g.response }
  }
  return { ok: true as const, session: s.session }
}

/** Student ids the caller may act on; null = unrestricted (finance/admin). */
async function scopedStudentIds(session: SessionPayload): Promise<string[] | null> {
  if (session.roles.some((r) => ADMIN_ROLES.has(r))) return null
  const access = await studentAccess(session, "finance:read")
  return access.all ? null : access.studentIds
}

/** Reads the full gateway config from the "finance.gateway" setting. */
async function gatewayConfig(): Promise<{ provider: "MANUAL" | "HTTP"; gatewayUrl?: string; apiKey?: string }> {
  const setting = await db.setting.findUnique({ where: { key: GATEWAY_SETTINGS_KEY } })
  try {
    const parsed = (JSON.parse(setting?.value ?? "{}") ?? {}) as { provider?: string; gatewayUrl?: string; apiKey?: string }
    return {
      provider: parsed.provider === "HTTP" ? "HTTP" : "MANUAL",
      gatewayUrl: parsed.gatewayUrl,
      apiKey: parsed.apiKey,
    }
  } catch {
    return { provider: "MANUAL" }
  }
}

/** GET /api/v1/online-payments/intents?status=&page= — finance sees all, portal sees its own. */
export async function GET(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "finance:read")
    if (!access.ok) return access.response

    const url = new URL(req.url)
    const p = parseListParams(url)
    const status = url.searchParams.get("status") ?? ""

    const studentIds = await scopedStudentIds(access.session)
    if (studentIds !== null && studentIds.length === 0) {
      return ok({ meta: listMeta(0, p), items: [] })
    }

    const where: Prisma.PaymentIntentWhereInput = {
      status: status || undefined,
      invoice: studentIds ? { studentId: { in: studentIds } } : undefined,
    }

    const [total, rows, paymentKeys] = await Promise.all([
      db.paymentIntent.count({ where }),
      db.paymentIntent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: p.skip,
        take: p.take,
        include: {
          invoice: {
            select: {
              invoiceNo: true,
              student: { select: { fullName: true, fullNameAr: true, studentNo: true } },
            },
          },
        },
      }),
      // M2: the keys of every booked payment (method + wallet + normalized
      // reference) — an intent whose key is in there gets the duplicate
      // warning finance sees beside it before confirming. The family heard
      // nothing when they sent it; the check is for the finance office.
      db.payment.findMany({ where: { reference: { not: null } }, select: { method: true, walletName: true, reference: true } }),
    ])
    const booked = new Set(paymentKeys.map((p) => `${p.method}|${p.walletName ?? ""}|${normalizeReference(p.reference)}`))

    return ok({
      meta: listMeta(total, p),
      items: rows.map((it) => {
        // Receipt linkage is written into gatewayPayload by the confirm route.
        let receiptNo: string | undefined
        let paymentId: string | undefined
        if (it.gatewayPayload) {
          try {
            const payload = JSON.parse(it.gatewayPayload) as { receiptNo?: string; paymentId?: string }
            receiptNo = payload.receiptNo
            paymentId = payload.paymentId
          } catch {
            // ignore malformed payload
          }
        }
        return {
          id: it.id,
          invoiceId: it.invoiceId,
          invoiceNo: it.invoice.invoiceNo,
          studentName: it.invoice.student.fullName,
          studentNameAr: it.invoice.student.fullNameAr,
          studentNo: it.invoice.student.studentNo,
          amount: it.amount,
          method: it.method,
          provider: it.provider,
          reference: it.reference,
          walletName: it.walletName,
          duplicateReference: !!it.reference && booked.has(`${it.method}|${it.walletName ?? ""}|${normalizeReference(it.reference)}`),
          status: it.status,
          receiptNo: receiptNo ?? null,
          paymentId: paymentId ?? null,
          completedAt: it.completedAt,
          createdAt: it.createdAt,
        }
      }),
    })
  })
}

/** POST /api/v1/online-payments/intents — submit an intent for an accessible invoice. */
export async function POST(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "finance:manage")
    if (!access.ok) return access.response

    const body = createSchema.parse(await req.json())

    // Fix task 3: card intents require a REAL gateway (HTTP provider with
    // URL + API key) — bank details alone never enable card payments. The
    // gate runs right after parsing, before any invoice work.
    const gateway = await gatewayConfig()
    if (body.method === "CARD" && !isRealGatewayConnected(gateway)) {
      return fail("VALIDATION_ERROR", "Card payments are not available — no payment gateway is connected", 422)
    }

    // M2: a wallet intent needs one of the school's ACTIVE wallets — the
    // server decides from its own list, never from the browser's word.
    let wallet: WalletConfig | null = null
    if (body.method === "WALLET") {
      const wallets = await getWallets()
      wallet = usableWallet(wallets, body.walletId)
      if (!wallet) return fail("VALIDATION_ERROR", "Choose an active wallet for a wallet payment", 422)
    }

    const studentIds = await scopedStudentIds(access.session)
    if (studentIds !== null && studentIds.length === 0) {
      return fail("FORBIDDEN", "No student linked to this account", 403)
    }

    const invoice = await db.invoice.findUnique({
      where: { id: body.invoiceId },
      include: {
        payments: { select: { amount: true } },
        paymentIntents: { where: { status: { in: ACTIVE_INTENT_STATUSES } }, select: { amount: true } },
      },
    })
    if (!invoice) return fail("NOT_FOUND", "Invoice not found", 404)
    if (studentIds && !studentIds.includes(invoice.studentId)) {
      return fail("FORBIDDEN", "Invoice is not linked to your account", 403)
    }
    // S5: a DRAFT invoice waits for approval — it takes no payment request.
    if (invoice.status === "DRAFT") {
      return fail("DRAFT_INVOICE", "A draft invoice waits for approval and takes no payment request", 409)
    }
    if (["PAID", "CANCELLED"].includes(invoice.status)) {
      return fail("ALREADY_SETTLED", "Invoice already settled", 409)
    }

    const activeIntents = invoice.paymentIntents.reduce((sum, it) => sum + it.amount, 0)
    // M3: what remains follows the ONE rule (credit notes and given-back
    // money join the arithmetic).
    const remaining = owedOf(invoice) - activeIntents
    if (body.amount > remaining + 0.001) {
      return fail("VALIDATION_ERROR", "Payment intent exceeds the remaining due", 422, { remaining: Math.max(0, remaining) })
    }

    // HTTP card intents are handed to the external gateway; manual ones wait
    // for the finance office to check the transfer reference.
    const provider = gateway.provider === "HTTP" && body.method === "CARD" ? "HTTP" : "MANUAL"
    const status = provider === "HTTP" ? "PENDING" : "AWAITING_CONFIRMATION"

    const intent = await db.paymentIntent.create({
      data: {
        schoolId: invoice.schoolId,
        invoiceId: invoice.id,
        amount: body.amount,
        method: body.method,
        provider,
        reference: body.reference || null,
        // M2: the wallet's name exactly as it is today; the list can change
        // later. Confirming copies it onto the payment.
        walletName: wallet?.name ?? null,
        status,
        gatewayPayload: provider === "HTTP" ? JSON.stringify({ submittedAt: new Date().toISOString() }) : null,
        createdById: access.session.sub,
      },
    })

    await logAudit({
      userId: access.session.sub,
      action: "CREATE",
      entity: "PaymentIntent",
      entityId: intent.id,
      meta: { invoiceId: invoice.id, amount: body.amount, method: body.method },
      ip: getClientIp(req),
    })

    return ok(
      {
        id: intent.id,
        invoiceId: intent.invoiceId,
        invoiceNo: invoice.invoiceNo,
        amount: intent.amount,
        method: intent.method,
        provider: intent.provider,
        reference: intent.reference,
        status: intent.status,
        createdAt: intent.createdAt,
      },
      201
    )
  })
}
