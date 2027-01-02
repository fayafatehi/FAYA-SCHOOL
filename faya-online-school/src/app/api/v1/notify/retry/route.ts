// U2 point 5: staff can press "Try again" on a FAILED row. On UNKNOWN the
// screen first says that the family may have got it already — the route
// refuses UNKNOWN by itself (the caller must send confirmUnknown).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { retryFailedRow } from "@/lib/outbox"

const schema = z.object({
  id: z.string().min(1),
  // UNKNOWN: the family may have got it already — the screen warns first.
  confirmUnknown: z.boolean().optional(),
})

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response
    const { id, confirmUnknown } = schema.parse(await req.json())

    const row = await db.notificationDelivery.findUnique({ where: { id }, select: { status: true, kind: true } })
    if (!row) return fail("NOT_FOUND", "Delivery not found", 404)
    if (row.status === "UNKNOWN" && !confirmUnknown) {
      return fail("MAY_HAVE_ARRIVED", "The company never answered — the family may have got it already. Confirm to send again.", 409)
    }
    if (row.status !== "FAILED" && row.status !== "UNKNOWN") {
      return fail("NOT_FAILED", "Only a failed message can be tried again", 409)
    }

    const done = await retryFailedRow(id)
    if (!done) return fail("CONFLICT", "The row moved — try again", 409)

    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "NotificationDelivery", entityId: id, meta: { from: row.status, retried: true }, ip: getClientIp(req) })
    return ok({ id, status: "QUEUED" })
  })
}
