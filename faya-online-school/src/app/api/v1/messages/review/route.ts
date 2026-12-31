// K3: the review screen's endpoint.
//
// POST /api/v1/messages/review — choose a person or a class and a period,
//   write a reason (at least 10 characters); only then the server returns
//   the conversations. Without a reason it answers 422, and there is no way
//   to list all messages. Every look is stored (who, whose, period, reason,
//   when) and the look's own audit row carries no words. The reviewer cannot
//   review their own conversations — they see them in their inbox.
// GET /api/v1/messages/review — the list of looks, for the same two roles.
//   Nobody can change or delete a look.
// READ ONLY: the answer gives no way to edit, delete, answer, or mark as
//   read — readAt is returned for context and never modified.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { canReviewMessages, reviewedConversations } from "@/lib/message-review"

const reviewSchema = z
  .object({
    targetKind: z.enum(["PERSON", "CLASS"]),
    targetId: z.string().min(1).max(64),
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
    reason: z.string().trim().min(10).max(2000),
  })
  .refine((b) => new Date(b.from) <= new Date(b.to), { message: "The period ends before it starts" })

/** POST /api/v1/messages/review */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!canReviewMessages(g.session.roles)) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const parsed = reviewSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data

    // A reviewer cannot open their own conversations through this screen.
    if (body.targetKind === "PERSON" && body.targetId === g.session.sub) {
      return fail("FORBIDDEN", "You cannot review your own messages here — they are in your inbox", 403)
    }
    if (body.targetKind === "CLASS") {
      const room = await db.classRoom.findUnique({ where: { id: body.targetId }, select: { id: true } })
      if (!room) return fail("NOT_FOUND", "Class not found", 404)
    } else {
      const person = await db.user.findUnique({ where: { id: body.targetId }, select: { id: true } })
      if (!person) return fail("NOT_FOUND", "Person not found", 404)
    }

    const school = await db.school.findFirst({ select: { id: true } })
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const from = new Date(body.from)
    const to = new Date(body.to)
    const look = await db.messageReviewLog.create({
      data: {
        schoolId: school.id,
        reviewerUserId: g.session.sub,
        targetKind: body.targetKind,
        targetId: body.targetId,
        periodFrom: from,
        periodTo: to,
        reason: body.reason,
      },
      select: { id: true },
    })

    const { conversations, excludedOwn } = await reviewedConversations({ targetKind: body.targetKind, targetId: body.targetId, from, to, reviewerUserId: g.session.sub })

    // The audit row says who looked at which target when — the reason lives
    // in the review log, not here.
    await logAudit({
      userId: g.session.sub,
      action: "MESSAGES_REVIEW",
      entity: "MessageReviewLog",
      entityId: look.id,
      meta: { targetKind: body.targetKind, targetId: body.targetId, from: from.toISOString(), to: to.toISOString() },
      ip: getClientIp(req),
    })

    return ok({ lookId: look.id, conversations, excludedOwn })
  })
}

/** GET /api/v1/messages/review — the stored looks. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!canReviewMessages(g.session.roles)) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const rows = await db.messageReviewLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { reviewer: { select: { fullName: true } } },
    })

    return ok({
      looks: rows.map((r) => ({
        id: r.id,
        reviewerName: r.reviewer.fullName,
        targetKind: r.targetKind,
        targetId: r.targetId,
        periodFrom: r.periodFrom.toISOString(),
        periodTo: r.periodTo.toISOString(),
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
      })),
    })
  })
}
