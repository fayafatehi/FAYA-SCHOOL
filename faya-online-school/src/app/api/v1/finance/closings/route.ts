// M5: the daily closing. The person counts first — the screen sends the
// counted amounts; the SERVER claims the money and works out the expected
// sums and the differences inside ONE Serializable transaction: every
// payment and every refund marked as paid that is in NO closing yet, up to
// this moment. Nothing lands in two closings and nothing falls between two,
// also when somebody pays at the same second. The very first closing starts
// at the beginning of today in the school's time zone; older payments stay
// without a closing. A difference needs a reason. Families and teachers
// never see any of this.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference, RolledBack, undoable } from "@/lib/seq"
import { round2 } from "@/lib/finance-extras"
import { MONEY_TOLERANCE } from "@/lib/invoice-money"
import { schoolDayStart } from "@/lib/ai-limits"

const countedSchema = z.object({
  method: z.enum(["CASH", "BANK_TRANSFER", "CARD", "ONLINE", "WALLET"]),
  walletName: z.string().trim().max(60).optional().or(z.literal("")),
  amount: z.number().min(0),
})

const createSchema = z.object({
  counted: z.array(countedSchema).max(20),
  note: z.string().trim().max(500).optional().or(z.literal("")),
})

/** Groups claimed money by method + wallet (the refund's payout channel decides its line). */
function keyOf(method: string | null, walletName: string | null): string {
  return `${method ?? ""}|${walletName ?? ""}`
}

/** GET /api/v1/finance/closings — the list for the tab, with the once-only note about older money. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    if (url.searchParams.get("format") === "csv") {
      // The CSV export rides on finance:export (checked below), so families
      // and teachers can never pull it either.
      const g2 = await guard(req, "finance:export")
      if (isGuardFailure(g2)) return g2.response
      const closings = await db.closing.findMany({ orderBy: { createdAt: "desc" }, include: { lines: { orderBy: [{ method: "asc" }, { walletName: "asc" }] } } })
      const rows = closings.flatMap((c) =>
        c.lines.map((l) => [
          c.closingNo,
          c.from.toISOString(),
          c.to.toISOString(),
          c.status,
          l.method,
          l.walletName ?? "",
          l.countPayments,
          l.received,
          l.givenBack,
          l.expected,
          l.counted ?? "",
          l.difference ?? "",
        ])
      )
      const csv = toCsvLocal(["Closing", "From", "To", "Status", "Method", "Wallet", "Payments", "Received", "Given back", "Expected", "Counted", "Difference"], rows)
      await logAudit({ userId: g.session.sub, action: "EXPORT", entity: "Closing", meta: { closings: closings.length }, ip: getClientIp(req) })
      return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="faya-daily-closings-${new Date().toISOString().slice(0, 10)}.csv"` } })
    }

    const closings = await db.closing.findMany({
      orderBy: { createdAt: "desc" },
      include: { lines: { orderBy: [{ method: "asc" }, { walletName: "asc" }] }, closedBy: { select: { fullName: true } }, confirmedBy: { select: { fullName: true } } },
    })

    // The once-only note: money from BEFORE the very first closing stays
    // without a closing — say how many and what they add up to.
    const first = closings.length > 0 ? closings[closings.length - 1] : null
    const schoolTz = (await db.school.findFirst({ select: { timezone: true } }))?.timezone ?? "Asia/Aden"
    const firstFrom = first?.from ?? schoolDayStart(new Date(), schoolTz)
    const [oldPayments, oldRefunds] = await Promise.all([
      db.payment.aggregate({ where: { closingId: null, paidAt: { lt: firstFrom } }, _count: { _all: true }, _sum: { amount: true } }),
      db.refund.aggregate({ where: { closingId: null, status: "PAID", paidAt: { lt: firstFrom } }, _count: { _all: true }, _sum: { amount: true } }),
    ])

    return ok({
      items: closings.map((c) => ({
        id: c.id,
        closingNo: c.closingNo,
        from: c.from,
        to: c.to,
        status: c.status,
        note: c.note,
        closedBy: c.closedBy?.fullName ?? null,
        confirmedBy: c.confirmedBy?.fullName ?? null,
        confirmedAt: c.confirmedAt,
        lines: c.lines.map((l) => ({
          id: l.id,
          method: l.method,
          walletName: l.walletName,
          countPayments: l.countPayments,
          received: l.received,
          givenBack: l.givenBack,
          expected: l.expected,
          counted: l.counted,
          difference: l.difference,
        })),
      })),
      // Only payments/refunds BEFORE the first closing's start stay out.
      older: { payments: oldPayments._count._all, received: round2(oldPayments._sum.amount ?? 0), refunds: oldRefunds._count._all, givenBack: round2(oldRefunds._sum.amount ?? 0) },
    })
  })
}

function toCsvLocal(headers: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n")
}

/** POST /api/v1/finance/closings — count the day and close it. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    for (const c of body.counted) {
      if (c.amount > 0 && c.amount * 100 !== Math.round(c.amount * 100) && Math.abs(c.amount * 100 - Math.round(c.amount * 100)) > 1e-6) {
        return fail("VALIDATION_ERROR", "Amounts carry at most two decimals", 422)
      }
    }

    type ClosingLine = { method: string | null; walletName: string | null; countPayments: number; received: number; givenBack: number; expected: number; counted: number | null; difference: number | null }
    type ClosingOutcome =
      | { ok: true; id: string; closingNo: string; lines: ClosingLine[] }
      | { ok: false; code: string; message: string; status: number }

    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const result = await undoable(() => nextReference(async (): Promise<ClosingOutcome> => {
      return db.$transaction(
        async (tx): Promise<ClosingOutcome> => {
          // The very first closing starts at the beginning of today in the
          // school's time zone; after that, at the previous closing's end.
          const last = await tx.closing.findFirst({ orderBy: { createdAt: "desc" } })
          const from = last ? last.to : schoolDayStart(new Date(), school?.timezone ?? "Asia/Aden")
          const to = new Date()

          // Claim EVERYTHING in no closing yet, up to this moment.
          const paymentCandidates = await tx.payment.findMany({ where: { closingId: null, paidAt: { gt: from, lte: to } }, select: { id: true } })
          const refundCandidates = await tx.refund.findMany({ where: { closingId: null, status: "PAID", paidAt: { gt: from, lte: to } }, select: { id: true } })
          if (paymentCandidates.length === 0 && refundCandidates.length === 0) {
            // Thrown: the closing row below must not survive either.
            throw new RolledBack<ClosingOutcome>({ ok: false, code: "NOTHING_TO_CLOSE", message: "Nothing new to close — every payment and paid-back refund is already in a closing.", status: 409 })
          }

          const seq = await tx.closing.count()
          const closingNo = `CLS-${new Date().getFullYear()}-${String(seq + 1).padStart(4, "0")}`
          const closing = await tx.closing.create({
            data: { schoolId: school!.id, closingNo, from, to, status: "OPEN", closedById: g.session.sub, note: body.note || null },
          })

          // The claims are conditional: a payment that raced into another
          // closing keeps that closing's id and is not claimed twice.
          const claimedPayments = await tx.payment.updateMany({
            where: { id: { in: paymentCandidates.map((p) => p.id) }, closingId: null },
            data: { closingId: closing.id },
          })
          const claimedRefunds = await tx.refund.updateMany({
            where: { id: { in: refundCandidates.map((r) => r.id) }, closingId: null },
            data: { closingId: closing.id },
          })
          if (claimedPayments.count + claimedRefunds.count === 0) {
            throw new RolledBack<ClosingOutcome>({ ok: false, code: "NOTHING_TO_CLOSE", message: "Nothing new to close — everything is already in a closing.", status: 409 })
          }

          // Read exactly what this closing claimed.
          const payments = await tx.payment.findMany({ where: { closingId: closing.id }, select: { method: true, walletName: true, amount: true } })
          const refunds = await tx.refund.findMany({ where: { closingId: closing.id }, select: { method: true, walletName: true, amount: true } })

          // Expected per method + wallet: received minus given back.
          const expected = new Map<string, { method: string | null; walletName: string | null; countPayments: number; received: number; givenBack: number }>()
          for (const p of payments) {
            const k = keyOf(p.method, p.walletName)
            const row = expected.get(k) ?? { method: p.method, walletName: p.walletName, countPayments: 0, received: 0, givenBack: 0 }
            row.countPayments += 1
            row.received = round2(row.received + p.amount)
            expected.set(k, row)
          }
          for (const r of refunds) {
            const k = keyOf(r.method, r.walletName)
            const row = expected.get(k) ?? { method: r.method, walletName: r.walletName, countPayments: 0, received: 0, givenBack: 0 }
            row.givenBack = round2(row.givenBack + r.amount)
            expected.set(k, row)
          }

          // The counted numbers the person sent — the server works out the
          // differences, never the browser.
          const counted = new Map<string, number>()
          for (const c of body.counted) counted.set(keyOf(c.method, c.walletName || null), round2(c.amount))

          const keys = new Set([...expected.keys(), ...counted.keys()])
          let hasDifference = false
          const lines: { method: string | null; walletName: string | null; countPayments: number; received: number; givenBack: number; expected: number; counted: number | null; difference: number | null }[] = []
          for (const k of keys) {
            const e = expected.get(k)
            const method = e?.method ?? k.split("|")[0]
            const walletName = e?.walletName ?? (k.split("|")[1] || null)
            const countedAmount = counted.has(k) ? counted.get(k)! : null
            const exp = round2((e?.received ?? 0) - (e?.givenBack ?? 0))
            const difference = countedAmount === null ? null : round2(countedAmount - exp)
            if (difference !== null && Math.abs(difference) > MONEY_TOLERANCE) hasDifference = true
            lines.push({ method, walletName, countPayments: e?.countPayments ?? 0, received: e?.received ?? 0, givenBack: e?.givenBack ?? 0, expected: exp, counted: countedAmount, difference })
          }
          // A difference needs a reason — on the closing itself.
          if (hasDifference && !(body.note ?? "").trim()) {
            throw new RolledBack<ClosingOutcome>({ ok: false, code: "VALIDATION_ERROR", message: "A difference needs a reason", status: 422 })
          }

          await tx.closingLine.createMany({
            data: lines
              .sort((a, b) => (a.method ?? "").localeCompare(b.method ?? ""))
              .map((l) => ({ closingId: closing.id, method: l.method || "OTHER", walletName: l.walletName, countPayments: l.countPayments, received: l.received, givenBack: l.givenBack, expected: l.expected, counted: l.counted, difference: l.difference })),
          })

          return { ok: true, id: closing.id, closingNo, lines }
        },
        { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
      )
    }))

    if (!result.ok) return fail(result.code, result.message, result.status)

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Closing",
      entityId: result.id,
      meta: { closingNo: result.closingNo, lines: result.lines.length },
      ip: getClientIp(req),
    })

    return ok({ id: result.id, closingNo: result.closingNo, lines: result.lines }, 201)
  })
}
