// K1: "My reports" — what the person who filed a concern can see about it:
// the number, the date and the state. Never the text again (the phone may be
// shared), never the notes, never anybody else's report.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** GET /api/v1/concerns/mine */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const rows = await db.concernReport.findMany({
      where: { reporterUserId: g.session.sub },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { referenceNo: true, createdAt: true, state: true },
    })

    return ok({
      reports: rows.map((r) => ({
        referenceNo: r.referenceNo,
        createdAt: r.createdAt.toISOString(),
        state: r.state,
      })),
    })
  })
}
