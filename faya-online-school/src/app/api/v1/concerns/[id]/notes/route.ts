// K1: officer's working notes on a concern. Append-only — the app offers no
// edit and no delete, and the audit row records who wrote on which report,
// never the words.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { mayReadConcernReport } from "@/lib/concern-access"
import { z } from "zod"

const noteSchema = z.object({ body: z.string().trim().min(1).max(2000) })

/** POST /api/v1/concerns/[id]/notes */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const parsed = noteSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }

    const report = await db.concernReport.findUnique({ where: { id }, select: { id: true, aboutOfficer: true } })
    if (!report || !(await mayReadConcernReport(g.session.sub, report, g.session.roles))) {
      return fail("NOT_FOUND", "Report not found", 404)
    }

    const author = await db.user.findUnique({ where: { id: g.session.sub }, select: { id: true, fullName: true } })
    if (!author) return fail("UNAUTHENTICATED", "Authentication required", 401)

    const note = await db.concernNote.create({
      data: { reportId: report.id, authorId: author.id, authorName: author.fullName, body: parsed.data.body },
      select: { id: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CONCERN_NOTE_CREATE",
      entity: "ConcernNote",
      entityId: note.id,
      meta: { reportId: report.id },
      ip: getClientIp(req),
    })

    return ok({ id: note.id }, 201)
  })
}
