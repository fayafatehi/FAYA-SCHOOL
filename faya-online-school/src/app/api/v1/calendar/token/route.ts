import { randomBytes } from "crypto"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** Private iCal feed path for a calendar token (the token IS the credential). */
function feedPath(token: string): string {
  return `/api/v1/calendar/feed.ics?token=${token}`
}

/** POST /api/v1/calendar/token — rotate (or create) the current user's calendar token. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const token = `cal_${randomBytes(24).toString("hex")}`
    await db.user.update({
      where: { id: g.session.sub },
      data: { calendarToken: token },
    })

    return ok({ feedPath: feedPath(token) }, 201)
  })
}

/** GET /api/v1/calendar/token — whether a token exists + its feed path. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const user = await db.user.findUnique({
      where: { id: g.session.sub },
      select: { calendarToken: true },
    })

    return ok({
      hasToken: !!user?.calendarToken,
      feedPath: user?.calendarToken ? feedPath(user.calendarToken) : null,
    })
  })
}
