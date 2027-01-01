// M5: the decision on a daily closing. finance:manage closes; somebody else
// with finance:approve confirms or sends it back with a reason — the person
// who closed it cannot confirm it, whatever their role is. Sent back means
// new counts on the SAME payments (the old counts stay in the log as
// amounts), and whoever counted last is the one who cannot confirm. Only a
// closing that was counted can be confirmed; a confirmed one never changes.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { staffHasPermission } from "@/lib/student-access"
import { countSchema, settle, type ClosingLineRow } from "@/lib/closings"
import { RolledBack, undoable } from "@/lib/seq"

const patchSchema = z.object({
  action: z.enum(["CONFIRM", "SEND_BACK"]),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
})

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
    // (Sending their own count back is fine: it only asks for a new one.)
    if (body.action === "CONFIRM" && closing.closedById && closing.closedById === g.session.sub) {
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
        // The reason for a difference (note) stays beside this one; who sent
        // it back is in the log. confirmedById/At are for CONFIRM only.
        const moved = await tx.closing.updateMany({
          where: { id, status: "OPEN", closedById: closing.closedById },
          data: { status: "SENT_BACK", sentBackReason: body.reason },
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

    // CONFIRM: only a closing that was counted, and only the count that this
    // person was checked against above (closedById).
    if (closing.status !== "OPEN") {
      return fail("CONFLICT", "This closing was sent back and has to be counted again first", 409)
    }
    const moved = await db.closing.updateMany({
      where: { id, status: "OPEN", closedById: closing.closedById },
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

    const body = countSchema.parse(await req.json())

    type Recount = { ok: true; lines: ClosingLineRow[] } | { ok: false; code: string; message: string; status: number; details?: unknown }
    const result = await undoable(() =>
      db.$transaction(
        async (tx): Promise<Recount> => {
          // First the state, so that nobody confirms the old count while the
          // new one is written. Whoever counts now is the closer from here on
          // and cannot confirm this count.
          const moved = await tx.closing.updateMany({
            where: { id, status: "SENT_BACK" },
            data: { status: "OPEN", note: body.note || null, closedById: g.session.sub },
          })
          if (moved.count === 0) {
            return { ok: false, code: "CONCURRENT_UPDATE", message: "The closing changed at the same moment. Refresh and try again.", status: 409 }
          }

          // The same payments as before — the set never grows or shrinks.
          const money = { method: true, walletName: true, amount: true } as const
          const payments = await tx.payment.findMany({ where: { closingId: id }, select: money })
          const refunds = await tx.refund.findMany({ where: { closingId: id }, select: money })
          const settled = settle(payments, refunds, body)
          if (!settled.ok) throw new RolledBack<Recount>({ ...settled, status: 422 })

          await tx.closingLine.deleteMany({ where: { closingId: id } })
          await tx.closingLine.createMany({ data: settled.lines.map((l) => ({ closingId: id, ...l })) })
          return { ok: true, lines: settled.lines }
        },
        { maxWait: 10_000, timeout: 30_000 }
      )
    )

    if (!result.ok) return fail(result.code, result.message, result.status, result.details)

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
