import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** GET /api/v1/auth/me — who the request is. U1: this goes through guard so
 *  a person whose role must set up two-step sign-in gets 403
 *  MFA_SETUP_REQUIRED like every other route. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const session = g.session
    return ok({
      id: session.sub,
      email: session.email,
      name: session.name,
      nameAr: session.nameAr,
      roles: session.roles,
      perms: session.perms,
    })
  })
}
