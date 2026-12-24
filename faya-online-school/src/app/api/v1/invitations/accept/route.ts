import { z } from "zod"

import { fail, guard, handle, isGuardFailure, ok } from "@/lib/api"
import { getClientIp, logAudit } from "@/lib/audit"
import { newPasswordSchema } from "@/lib/auth/password"
import { acceptInvitation, InvitationError } from "@/lib/invitations"
import { rateLimit } from "@/lib/rate-limit"

const token = z.string().min(20).max(100)
const acceptSchema = z.union([
  z.object({ token, useMyLogin: z.literal(true) }),
  z.object({
    token,
    email: z.string().trim().toLowerCase().email().max(200),
    password: newPasswordSchema,
    locale: z.enum(["en", "ar"]).default("en"),
  }),
])

/** POST: uses a link from staff. The link is the proof, so no sign-in is needed for a new login. */
export async function POST(req: Request) {
  return handle(async () => {
    const ip = getClientIp(req)
    if (!rateLimit(`invite:${ip}`, 20, 15 * 60_000).allowed) return fail("RATE_LIMITED", "Too many attempts. Try again later.", 429)

    const body = acceptSchema.parse(await req.json())
    let how: Parameters<typeof acceptInvitation>[1]
    if ("useMyLogin" in body) {
      const g = await guard(req)
      if (isGuardFailure(g)) return g.response
      how = { userId: g.session.sub }
    } else {
      how = body
    }
    try {
      const { id, userId, waiting } = await acceptInvitation(body.token, how)
      await logAudit({ userId, action: "INVITATION_USED", entity: "Invitation", entityId: id, ip })
      return ok({ waiting }, 201)
    } catch (e) {
      if (e instanceof InvitationError) return fail(e.code, e.message, e.status)
      throw e
    }
  })
}
