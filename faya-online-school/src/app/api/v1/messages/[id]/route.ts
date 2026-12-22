// Mark a message as read (recipient only).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"

const patchSchema = z.object({ action: z.literal("read") })

/** PATCH /api/v1/messages/[id] — body { action: "read" } */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    patchSchema.parse(await req.json())
    const { id } = await ctx.params

    const message = await db.message.findUnique({ where: { id } })
    if (!message) return fail("NOT_FOUND", "Message not found", 404)
    if (message.recipientId !== g.session.sub) {
      return fail("FORBIDDEN", "You can only mark your own messages as read", 403)
    }

    const updated = await db.message.update({ where: { id }, data: { readAt: new Date() } })

    return ok({ readAt: updated.readAt })
  })
}
