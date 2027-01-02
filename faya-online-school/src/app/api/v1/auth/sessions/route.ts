// U1 point 11: "Sign out everywhere". The session version goes up, so every
// session signed before is over — the person's own browser gets a new session
// at once, every other device stops at the next request.
import { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { signSessionForUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/auth/session"

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const claimed = await db.user.updateMany({
      where: { id: g.session.sub, isActive: true },
      data: { sessionVersion: { increment: 1 } },
    })

    await logAudit({ userId: g.session.sub, action: "SIGNED_OUT_EVERYWHERE", entity: "User", entityId: g.session.sub, ip: getClientIp(req) })

    const sessionToken = claimed.count === 1 ? await signSessionForUser(db, g.session.sub) : null
    const res = NextResponse.json({ ok: true, data: { signedOut: true } })
    if (sessionToken) res.cookies.set(SESSION_COOKIE, sessionToken, SESSION_COOKIE_OPTIONS)
    return res
  })
}
