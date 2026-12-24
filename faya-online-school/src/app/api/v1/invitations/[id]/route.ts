import { z } from "zod"

import { fail, guard, handle, isGuardFailure, ok } from "@/lib/api"
import { getClientIp, logAudit } from "@/lib/audit"
import { decideInvitation, InvitationError } from "@/lib/invitations"

const decideSchema = z.object({ action: z.enum(["REVOKE", "APPROVE", "DECLINE"]) })

/** PATCH: withdraw an unused link, or approve or decline a parent who used one. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const { action } = decideSchema.parse(await req.json())
    try {
      const result = await decideInvitation(g.session, id, action)
      await logAudit({ userId: g.session.sub, action: `INVITATION_${action}`, entity: "Invitation", entityId: id, ip: getClientIp(req) })
      return ok(result)
    } catch (e) {
      if (e instanceof InvitationError) return fail(e.code, e.message, e.status)
      throw e
    }
  })
}
