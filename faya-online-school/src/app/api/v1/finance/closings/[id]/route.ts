// M5: the decision on a daily closing. finance:manage closes; somebody else
// with finance:approve confirms or sends it back with a reason — the person
// who closed it cannot confirm it, whatever their role is. Sent back means
// new counts on the SAME payments (the old counts stay in the log as
// amounts); a confirmed closing never changes.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { staffHasPermission } from "@/lib/student-access"
import { round2 } from "@/lib/finance-extras"
import { MONEY_TOLERANCE } from "@/lib/invoice-money"
import { RolledBack, undoable } from "@/lib/seq"

const patchSchema = z.object({
  action: z.enum(["CONFIRM", "SEND_BACK"]),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
})

const recountSchema = z.object({
  counted: z
    .array(
      z.object({
        method: z.enum(["CASH", "BANK_TRANSFER", "CARD", "ONLINE", "WALLET", "OTHER"]),
        walletName: z.string().trim().max(60).optional().or(z.literal("")),
        amount: z.number().min(0),
      })
    )
    .max(20),
  note: z.string().trim().max(500).optional().or(z.literal("")),
})

type Counted = { method: string; walletName: string | null; amount: number }

/** PATCH /api/v1/finance/closings/[id] — confirm, or send back with a reason. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const closing = await db.closing.findUnique({ where: { id } })
    if (!closing) return fail("NOT_FOUND", "Closing not found", 404)

    const body = patchSchema.parse(await req.json())
    // Confirming and sending back need finance:approve — and the person who
    // closed the day cannot confirm it, whatever their role is.
    if (!staffHasPermission(g.session.roles, "finance:approve")) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }
    if (closing.closedById && closing.closedById === g.session.sub) {
      return fail("FORBIDDEN", "The person who closed the day cannot confirm it", 403)
    }
    if (closing.status === "CONFIRMED") {
      return fail("CONFLICT", "A confirmed closing never changes", 409)
    }
    if (body.action === "SEND_BACK" && !(body.reason ?? "").trim()) {
      return fail("VALIDATION_ERROR", "A send-back needs a reason", 422)
    }

    if (body.action === "SEND_BACK") {
      // The old counts stay in the log as amounts — the new ones replace
      // them on the closing.
      const oldLines = await db.closingLine.findMany({ where: { closingId: id } })
      const result = await db.$transaction(async (tx) => {
        // The reason lives on the closing's note; who sent it back is in the
        // log. confirmedById/At stay for the CONFIRM decision only.
        const moved = await tx.closing.updateMany({
          where: { id, status: { in: ["OPEN"] } },
          data: { status: "SENT_BACK", note: body.reason || null },
        })
        if (moved.count === 0) return false
        return true
      })
      if (!result) return fail("CONCURRENT_UPDATE", "The closing was decided at the same moment. Refresh and try again.", 409)
      await logAudit({
        userId: g.session.sub,
        action: "UPDATE",
        entity: "Closing",
        entityId: id,
        meta: {
          closingNo: closing.closingNo,
          to: "SENT_BACK",
          // The old counts as amounts — document numbers and amounts may be
          // logged; reasons never are.
          oldCounts: oldLines.map((l) => ({ method: l.method, walletName: l.walletName, counted: l.counted, difference: l.difference })),
        },
        ip: getClientIp(req),
      })
      return ok({ id, status: "SENT_BACK" })
    }

    // CONFIRM
    const moved = await db.closing.updateMany({
      where: { id, status: { in: ["OPEN", "SENT_BACK"] } },
      data: { status: "CONFIRMED", confirmedById: g.session.sub, confirmedAt: new Date() },
    })
    if (moved.count === 0) {
      return fail("CONCURRENT_UPDATE", "The closing was decided at the same moment. Refresh and try again.", 409)
    }
    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Closing",
      entityId: id,
      meta: { closingNo: closing.closingNo, to: "CONFIRMED" },
      ip: getClientIp(req),
    })
    return ok({ id, status: "CONFIRMED" })
  })
}

/** POST /api/v1/finance/closings/[id] — new counts on the same payments (after a send-back). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const closing = await db.closing.findUnique({ where: { id } })
    if (!closing) return fail("NOT_FOUND", "Closing not found", 404)
    if (closing.status === "CONFIRMED") return fail("CONFLICT", "A confirmed closing never changes", 409)
    if (closing.status !== "SENT_BACK") {
      return fail("VALIDATION_ERROR", "Only a sent-back closing takes new counts", 422)
    }

    const body = recountSchema.parse(await req.json())

    const result = await undoable(
      () =>
        db.$transaction(
          async (tx): Promise<{ ok: true; lines: { method: string; walletName: string | null; countPayments: number; received: number; givenBack: number; expected: number; counted: number | null; difference: number | null }[] } | { ok: false; code: string; message: string; status: number }> => {
            // The same payments as before — the set never grows or shrinks.
            const payments = await tx.payment.findMany({ where: { closingId: id }, select: { method: true, walletName: true, amount: true } })
            const refunds = await tx.refund.findMany({ where: { closingId: id }, select: { method: true, walletName: true, amount: true } })
            if (payments.length === 0 && refunds.length === 0) {
              return { ok: false, code: "NOT_FOUND", message: "The closing holds no money", status: 404 }
            }

            const expected = new Map<string, { method: string; walletName: string | null; countPayments: number; received: number; givenBack: number }>()
            for (const p of payments) {
              const k = `${p.method}|${p.walletName ?? ""}`
              const row = expected.get(k) ?? { method: p.method, walletName: p.walletName, countPayments: 0, received: 0, givenBack: 0 }
              row.countPayments += 1
              row.received = round2(row.received + p.amount)
              expected.set(k, row)
            }
            for (const r of refunds) {
              const k = `${r.method ?? "OTHER"}|${r.walletName ?? ""}`
              const row = expected.get(k) ?? { method: r.method ?? "OTHER", walletName: r.walletName, countPayments: 0, received: 0, givenBack: 0 }
              row.givenBack = round2(row.givenBack + r.amount)
              expected.set(k, row)
            }

            const counted = new Map<string, number>()
            for (const c of body.counted as Counted[]) counted.set(`${c.method}|${c.walletName ?? ""}`, round2(c.amount))

            const keys = new Set([...expected.keys(), ...counted.keys()])
            let hasDifference = false
            const lines: { method: string; walletName: string | null; countPayments: number; received: number; givenBack: number; expected: number; counted: number | null; difference: number | null }[] = []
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
            if (hasDifference && !(body.note ?? "").trim()) {
              throw new RolledBack({ ok: false, code: "VALIDATION_ERROR", message: "A difference needs a reason", status: 422 })
            }

            await tx.closingLine.deleteMany({ where: { closingId: id } })
            await tx.closingLine.createMany({
              data: lines.map((l) => ({ closingId: id, method: l.method || "OTHER", walletName: l.walletName, countPayments: l.countPayments, received: l.received, givenBack: l.givenBack, expected: l.expected, counted: l.counted, difference: l.difference })),
            })
            await tx.closing.updateMany({ where: { id, status: "SENT_BACK" }, data: { status: "OPEN", note: body.note || null } })
            return { ok: true, lines }
          },
          { maxWait: 10_000, timeout: 30_000 }
        )
    )

    if (!result.ok) return fail(result.code, result.message, result.status)

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Closing",
      entityId: id,
      meta: { closingNo: closing.closingNo, to: "OPEN", recounted: true },
      ip: getClientIp(req),
    })

    return ok({ id, status: "OPEN", lines: result.lines })
  })
}
