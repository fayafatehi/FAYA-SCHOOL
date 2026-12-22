import { NextResponse } from "next/server"

import { getSession, SESSION_COOKIE } from "@/lib/auth/session"
import { logAudit } from "@/lib/audit"

export async function POST() {
  const session = await getSession()
  const res = NextResponse.json({ ok: true, data: null })
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 })
  res.cookies.set("faya_mfa", "", { httpOnly: true, path: "/", maxAge: 0 })
  if (session) {
    await logAudit({ userId: session.sub, action: "LOGOUT", entity: "User", entityId: session.sub })
  }
  return res
}
