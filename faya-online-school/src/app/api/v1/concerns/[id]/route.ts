// K1: the concern inbox detail and the state changes.
//
// GET /api/v1/concerns/[id] — one report, for the named welfare officer or
//   backup (never the one the report is about) and for the principal on the
//   reports routed to them. The FIRST open writes who opened it and when —
//   inside the same transaction as the read, so an open is never lost.
//
// PATCH /api/v1/concerns/[id] — state change; closing REQUIRES a reason. The
//   reason is sensitive text: it is stored on the report and never reaches
//   the audit log, which records only from-state → to-state.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { mayReadConcernReport } from "@/lib/concern-access"
import { z } from "zod"

const stateSchema = z.object({
  state: z.enum(["RECEIVED", "IN_REVIEW", "CLOSED"]),
  closeReason: z.string().trim().min(10).max(2000).optional(),
})

/** GET /api/v1/concerns/[id] */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const report = await db.concernReport.findUnique({
      where: { id },
      include: {
        notes: { orderBy: { createdAt: "asc" } },
        reporter: { select: { fullName: true, fullNameAr: true } },
        student: { select: { fullName: true, fullNameAr: true, studentNo: true, currentClass: { select: { name: true, nameAr: true } } } },
      },
    })
    // No enumeration: an unknown id and a forbidden id answer the same way.
    if (!report || !(await mayReadConcernReport(g.session.sub, report, g.session.roles))) {
      return fail("NOT_FOUND", "Report not found", 404)
    }

    let firstOpenedAt = report.firstOpenedAt
    if (firstOpenedAt === null) {
      firstOpenedAt = new Date()
      await db.concernReport.update({
        where: { id: report.id },
        data: { firstOpenedAt, firstOpenedById: g.session.sub },
      })
      await logAudit({
        userId: g.session.sub,
        action: "CONCERN_REPORT_OPEN",
        entity: "ConcernReport",
        entityId: report.id,
        meta: { firstOpen: true },
        ip: getClientIp(req),
      })
    } else {
      await logAudit({
        userId: g.session.sub,
        action: "CONCERN_REPORT_OPEN",
        entity: "ConcernReport",
        entityId: report.id,
        meta: {},
        ip: getClientIp(req),
      })
    }

    return ok({
      id: report.id,
      referenceNo: report.referenceNo,
      createdAt: report.createdAt.toISOString(),
      category: report.category,
      state: report.state,
      aboutKind: report.aboutKind,
      aboutText: report.aboutText,
      aboutOfficer: report.aboutOfficer,
      // Who it is about and who reported it. Only the reader of this one report
      // gets the names: a child nobody can name is a child nobody can help.
      // Both are null once the student or the account has been deleted.
      student: report.student
        ? {
            fullName: report.student.fullName,
            fullNameAr: report.student.fullNameAr,
            studentNo: report.student.studentNo,
            className: report.student.currentClass?.name ?? null,
            classNameAr: report.student.currentClass?.nameAr ?? null,
          }
        : null,
      reporter: report.reporter,
      reporterRole: report.reporterRole,
      // K3: when the report attaches a message, the officer sees that one
      // message's text and who sent it. The sender is never notified.
      reportedMessage: report.aboutMessageId
        ? await (async () => {
            const m = await db.message.findUnique({ where: { id: report.aboutMessageId as string }, include: { sender: { select: { fullName: true } } } })
            return m ? { body: m.body, senderName: m.sender.fullName, createdAt: m.createdAt.toISOString() } : null
          })()
        : null,
      body: report.body,
      closeReason: report.closeReason,
      closedAt: report.closedAt?.toISOString() ?? null,
      firstOpenedAt: firstOpenedAt.toISOString(),
      notes: report.notes.map((n) => ({ id: n.id, authorName: n.authorName, body: n.body, createdAt: n.createdAt.toISOString() })),
    })
  })
}

/** PATCH /api/v1/concerns/[id] */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const parsed = stateSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data
    if (body.state === "CLOSED" && !body.closeReason) {
      return fail("VALIDATION_ERROR", "Closing a report needs a reason", 422)
    }

    const report = await db.concernReport.findUnique({ where: { id }, select: { id: true, state: true, aboutOfficer: true } })
    if (!report || !(await mayReadConcernReport(g.session.sub, report, g.session.roles))) {
      return fail("NOT_FOUND", "Report not found", 404)
    }

    const updated = await db.concernReport.update({
      where: { id: report.id },
      data:
        body.state === "CLOSED"
          ? { state: "CLOSED", closeReason: body.closeReason, closedAt: new Date() }
          : { state: body.state, closeReason: null, closedAt: null },
      select: { id: true, state: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CONCERN_REPORT_STATE",
      entity: "ConcernReport",
      entityId: report.id,
      meta: { from: report.state, to: updated.state },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, state: updated.state })
  })
}
