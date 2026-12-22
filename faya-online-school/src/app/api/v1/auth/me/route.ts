import { getSession } from "@/lib/auth/session"
import { ok, fail } from "@/lib/api"

export async function GET() {
  const session = await getSession()
  if (!session) return fail("UNAUTHENTICATED", "Not signed in", 401)
  return ok({
    id: session.sub,
    email: session.email,
    name: session.name,
    nameAr: session.nameAr,
    roles: session.roles,
    perms: session.perms,
  })
}
