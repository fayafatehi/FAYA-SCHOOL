import { z } from "zod"

import { fail, guard, handle, isGuardFailure, ok } from "@/lib/api"
import { getClientIp, logAudit } from "@/lib/audit"
import { canInvite, createInvitation, INVITATION_KINDS, InvitationError, listOpenInvitations } from "@/lib/invitations"

const createSchema = z.object({
  kind: z.enum(INVITATION_KINDS),
  recordId: z.string().min(1),
  roleKey: z.string().optional(),
})

/** GET: links not used yet and parents waiting for approval. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!INVITATION_KINDS.some((k) => canInvite(g.session.perms, k))) return fail("FORBIDDEN", "Insufficient permissions", 403)
    return ok({ items: await listOpenInvitations(g.session.perms) })
  })
}

/** POST: makes a one-time link. The answer is the only place the link ever appears. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const body = createSchema.parse(await req.json())
    try {
      const { id, token, expiresAt } = await createInvitation(g.session, body)
      await logAudit({ userId: g.session.sub, action: "INVITE", entity: "Invitation", entityId: id, meta: { kind: body.kind, recordId: body.recordId }, ip: getClientIp(req) })
      return ok({ id, path: `/invite/${token}`, expiresAt }, 201)
    } catch (e) {
      if (e instanceof InvitationError) return fail(e.code, e.message, e.status)
      throw e
    }
  })
}
