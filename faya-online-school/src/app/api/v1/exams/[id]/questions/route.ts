// Exam questions management: attach/detach bank questions with per-exam
// points and ordering (manage rights via assertExamManage).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { assertExamManage } from "@/lib/exams"

const attachSchema = z.object({
  questionIds: z.array(z.string().min(1)).min(1).max(100),
  points: z.number().int().min(1).max(100).optional(), // override all attached
})

const detachSchema = z.object({
  questionId: z.string().min(1),
})

/** POST /api/v1/exams/[id]/questions — attach questions from the bank. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({ where: { id } })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)
    if (exam.status === "CLOSED") return fail("VALIDATION_ERROR", "Exam is closed", 422)

    const body = attachSchema.parse(await req.json())
    const bank = await db.questionBank.findMany({ where: { id: { in: body.questionIds } } })
    if (bank.length !== body.questionIds.length) return fail("NOT_FOUND", "One or more questions were not found", 404)

    const maxOrder = await db.examQuestion.aggregate({ where: { examId: id }, _max: { orderIndex: true } })
    let orderIndex = (maxOrder._max.orderIndex ?? -1) + 1
    await db.examQuestion.createMany({
      data: body.questionIds.map((qid) => {
        const q = bank.find((b) => b.id === qid)!
        return { examId: id, questionBankId: qid, orderIndex: orderIndex++, points: body.points ?? q.points }
      }),
    })

    // Keep the exam total in sync with the sum of question points.
    const total = await db.examQuestion.aggregate({ where: { examId: id }, _sum: { points: true } })
    await db.exam.update({ where: { id }, data: { totalScore: total._sum.points ?? exam.totalScore } })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "ExamQuestion",
      entityId: id,
      meta: { attached: body.questionIds.length, totalScore: total._sum.points },
      ip: getClientIp(req),
    })

    return ok({ attached: body.questionIds.length, totalScore: total._sum.points }, 201)
  })
}

/** DELETE /api/v1/exams/[id]/questions — detach one question (before delivery). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({ where: { id } })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)
    if (exam.status === "CLOSED") return fail("VALIDATION_ERROR", "Exam is closed", 422)

    const body = detachSchema.parse(await req.json())
    const existing = await db.examQuestion.findUnique({ where: { id: body.questionId } })
    if (!existing || existing.examId !== id) return fail("NOT_FOUND", "Question is not attached to this exam", 404)

    await db.examQuestion.delete({ where: { id: body.questionId } })
    const total = await db.examQuestion.aggregate({ where: { examId: id }, _sum: { points: true } })
    await db.exam.update({ where: { id }, data: { totalScore: total._sum.points ?? exam.totalScore } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "ExamQuestion",
      entityId: body.questionId,
      meta: { examId: id },
      ip: getClientIp(req),
    })

    return ok({ detached: body.questionId, totalScore: total._sum.points })
  })
}
