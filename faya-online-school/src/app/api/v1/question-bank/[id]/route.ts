// Question bank item: update / delete (blocked while attached to any exam).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { QUESTION_TYPES } from "@/lib/grading"

const optionList = z.array(z.string().trim().min(1).max(300)).max(6)

const patchSchema = z.object({
  subjectId: z.string().min(1).nullable().optional(),
  type: z.enum(QUESTION_TYPES).optional(),
  text: z.string().trim().min(3).max(2000).optional(),
  textAr: z.string().trim().max(2000).nullable().optional(),
  options: optionList.optional(),
  correctAnswer: z.string().trim().max(300).nullable().optional(),
  points: z.number().int().min(1).max(100).optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).nullable().optional(),
})

/** PATCH /api/v1/question-bank/[id] */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const existing = await db.questionBank.findUnique({ where: { id } })
    if (!existing) return fail("NOT_FOUND", "Question not found", 404)

    const body = patchSchema.parse(await req.json())
    const nextType = body.type ?? existing.type
    const nextOptions = body.options ?? (existing.options ? (JSON.parse(existing.options) as string[]) : [])
    const nextCorrect = body.correctAnswer !== undefined ? body.correctAnswer : existing.correctAnswer

    if (nextType === "MCQ" || nextType === "TRUE_FALSE") {
      if (nextOptions.length < 2) return fail("VALIDATION_ERROR", "Choice questions need at least two options", 422)
      const idx = Number(nextCorrect)
      if (nextCorrect === null || !Number.isInteger(idx) || idx < 0 || idx >= nextOptions.length) {
        return fail("VALIDATION_ERROR", "correctAnswer must be the index of the correct option", 422)
      }
    }
    if (nextType === "SHORT_ANSWER" && !nextCorrect) {
      return fail("VALIDATION_ERROR", "Short-answer questions need a model answer", 422)
    }

    const updated = await db.questionBank.update({
      where: { id },
      data: {
        subjectId: body.subjectId !== undefined ? body.subjectId || null : undefined,
        type: body.type,
        text: body.text,
        textAr: body.textAr !== undefined ? body.textAr || null : undefined,
        options: body.options ? JSON.stringify(body.options) : undefined,
        correctAnswer: body.correctAnswer !== undefined ? body.correctAnswer || null : undefined,
        points: body.points,
        difficulty: body.difficulty !== undefined ? body.difficulty || null : undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "QuestionBank",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/question-bank/[id] — refused while the question is used by an exam. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const existing = await db.questionBank.findUnique({
      where: { id },
      include: { _count: { select: { examQuestions: true } } },
    })
    if (!existing) return fail("NOT_FOUND", "Question not found", 404)
    if (existing._count.examQuestions > 0) {
      return fail("IN_USE", "Question is attached to examinations and cannot be deleted", 409)
    }

    await db.questionBank.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "QuestionBank",
      entityId: id,
      meta: { text: existing.text },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
