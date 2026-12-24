// FUT-03 batch 1: list the current user's registered passkeys.
//
// GET /api/v1/auth/passkey
//   Any active session. Returns the caller's credentials only — never the
//   public key bytes (ids are shown truncated for display).
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** GET /api/v1/auth/passkey */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const rows = await db.passkeyCredential.findMany({
      where: { userId: g.session.sub },
      orderBy: { createdAt: "desc" },
      select: { id: true, deviceType: true, backedUp: true, transports: true, createdAt: true, lastUsedAt: true },
    })

    return ok({
      passkeys: rows.map((r) => ({ ...r, transports: r.transports ? (JSON.parse(r.transports) as string[]) : [] })),
    })
  })
}
