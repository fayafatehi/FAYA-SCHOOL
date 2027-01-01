// M5: the daily closing. The person counts first — the screen sends the
// counted amounts; the SERVER claims the money and works out the expected
// sums and the differences inside ONE Serializable transaction: every
// payment and every refund marked as paid that is in NO closing yet. Nothing
// lands in two closings and nothing falls between two: a payment that was
// saved in the same second, but after a closing read the money, still has no
// closing, and the next one takes it, whatever its time says. The very first
// closing starts at the beginning of today in the school's time zone; older
// payments stay without a closing. Every way of payment that holds money has
// to be counted, and a difference needs a reason. Families and teachers never
// see any of this.
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference, RolledBack, undoable } from "@/lib/seq"
import { round2 } from "@/lib/finance-extras"
import { channelsOf, countSchema, settle, type ClosingLineRow } from "@/lib/closings"
import { schoolDayStart } from "@/lib/ai-limits"

/** Where the school's closings begin: the first one's start, or today. */
async function closingsBegin(client: Prisma.TransactionClient, timezone: string): Promise<Date> {
  const first = await client.closing.findFirst({ orderBy: { from: "asc" }, select: { from: true } })
  return first?.from ?? schoolDayStart(new Date(), timezone)
}

/** Money in no closing yet. Nothing about it depends on the last closing. */
const openPayments = (since: Date) => ({ closingId: null, paidAt: { gte: since } })
const openRefunds = (since: Date) => ({ closingId: null, status: "PAID", paidAt: { gte: since } })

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
    const schoolTz = (await db.school.findFirst({ select: { timezone: true } }))?.timezone ?? "Asia/Aden"
    const begin = await closingsBegin(db, schoolTz)
    const channel = { method: true, walletName: true } as const
    const [oldPayments, oldRefunds, waitingPayments, waitingRefunds] = await Promise.all([
      db.payment.aggregate({ where: { closingId: null, paidAt: { lt: begin } }, _count: { _all: true }, _sum: { amount: true } }),
      db.refund.aggregate({ where: { closingId: null, status: "PAID", paidAt: { lt: begin } }, _count: { _all: true }, _sum: { amount: true } }),
      db.payment.findMany({ where: openPayments(begin), select: channel, distinct: ["method", "walletName"] }),
      db.refund.findMany({ where: openRefunds(begin), select: channel, distinct: ["method", "walletName"] }),
    ])

    return ok({
      items: closings.map((c) => ({
        id: c.id,
        closingNo: c.closingNo,
        from: c.from,
        to: c.to,
        status: c.status,
        note: c.note,
        sentBackReason: c.sentBackReason,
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
      // What has to be counted now, by name only: the expected sums appear
      // after the counts are in.
      channels: channelsOf([...waitingPayments, ...waitingRefunds]),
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

    const body = countSchema.parse(await req.json())

    type ClosingOutcome =
      | { ok: true; id: string; closingNo: string; lines: ClosingLineRow[] }
      | { ok: false; code: string; message: string; status: number; details?: unknown }

    const school = await db.school.findFirst()
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const result = await undoable(() => nextReference(async (): Promise<ClosingOutcome> => {
      return db.$transaction(
        async (tx): Promise<ClosingOutcome> => {
          // For the paper: from the end of the last closing to now. What is
          // taken does not depend on these two.
          const begin = await closingsBegin(tx, school.timezone ?? "Asia/Aden")
          const last = await tx.closing.findFirst({ orderBy: { to: "desc" }, select: { to: true } })

          const money = { id: true, method: true, walletName: true, amount: true } as const
          const payments = await tx.payment.findMany({ where: openPayments(begin), select: money })
          const refunds = await tx.refund.findMany({ where: openRefunds(begin), select: money })
          if (payments.length === 0 && refunds.length === 0) {
            return { ok: false, code: "NOTHING_TO_CLOSE", message: "Nothing new to close: every payment and paid-back refund is already in a closing.", status: 409 }
          }

          // The server works out the differences, never the browser.
          const settled = settle(payments, refunds, body)
          if (!settled.ok) return { ...settled, status: 422 }

          const seq = await tx.closing.count()
          const closingNo = `CLS-${new Date().getFullYear()}-${String(seq + 1).padStart(4, "0")}`
          const closing = await tx.closing.create({
            data: { schoolId: school.id, closingNo, from: last?.to ?? begin, to: new Date(), status: "OPEN", closedById: g.session.sub, note: body.note || null },
          })

          // The claims are conditional: money that raced into another closing
          // stays there, and this closing starts again from current data.
          const tookPayments = await tx.payment.updateMany({ where: { id: { in: payments.map((p) => p.id) }, closingId: null }, data: { closingId: closing.id } })
          const tookRefunds = await tx.refund.updateMany({ where: { id: { in: refunds.map((r) => r.id) }, closingId: null }, data: { closingId: closing.id } })
          if (tookPayments.count !== payments.length || tookRefunds.count !== refunds.length) {
            throw new RolledBack<ClosingOutcome>({ ok: false, code: "CONCURRENT_UPDATE", message: "Somebody closed the day at the same moment. Refresh and try again.", status: 409 })
          }

          const lines = settled.lines
          await tx.closingLine.createMany({ data: lines.map((l) => ({ closingId: closing.id, ...l })) })

          return { ok: true, id: closing.id, closingNo, lines }
        },
        { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
      )
    }))

    if (!result.ok) return fail(result.code, result.message, result.status, result.details)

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
