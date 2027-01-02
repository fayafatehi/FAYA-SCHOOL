// U1 point 10 + 11: the own password, on the security page. The current one,
// and a new one by newPasswordSchema. The session version goes up — sessions
// signed before are over — and the own browser gets a new session at once.
import { NextResponse } from "next/server"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hashPassword, verifyPassword, newPasswordSchema } from "@/lib/auth/password"
import { signSessionForUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/auth/session"

const schema = z.object({ currentPassword: z.string().min(1), newPassword: newPasswordSchema })

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const { currentPassword, newPassword } = schema.parse(await req.json())
    const user = await db.user.findUnique({ where: { id: g.session.sub } })
    if (!user || !user.isActive) return fail("INVALID_CREDENTIALS", "Invalid email or password", 401)

    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      return fail("INVALID_CREDENTIALS", "The current password is not right", 401)
    }

    await db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
    })

    await logAudit({ userId: user.id, action: "PASSWORD_CHANGED", entity: "User", entityId: user.id, ip: getClientIp(req) })

    const sessionToken = await signSessionForUser(db, user.id)
    const res = NextResponse.json({ ok: true, data: { changed: true } })
    if (sessionToken) res.cookies.set(SESSION_COOKIE, sessionToken, SESSION_COOKIE_OPTIONS)
    return res
  })
}
