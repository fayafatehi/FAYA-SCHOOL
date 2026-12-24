// Question bank (Phase 6): bilingual questions across MCQ, TRUE_FALSE,
// SHORT_ANSWER and ESSAY types, reusable across examinations.
import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { parseListParams, listMeta } from "@/lib/api"
import { QUESTION_TYPES } from "@/lib/grading"
import { questionScope } from "@/lib/question-bank"

const optionList = z.array(z.string().trim().min(1).max(300)).max(6)

const createSchema = z.object({
  subjectId: z.string().min(1).nullable().optional(),
  type: z.enum(QUESTION_TYPES).default("MCQ"),
  text: z.string().trim().min(3).max(2000),
  textAr: z.string().trim().max(2000).nullable().optional(),
  options: optionList.optional(),
  correctAnswer: z.string().trim().max(300).nullable().optional(),
  points: z.number().int().min(1).max(100).default(1),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
})

/**
 * GET /api/v1/question-bank?subjectId&type&search — paginated bank listing.
 * Rows hold the answers: exam managers only, and teachers their own subjects.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const mine = await questionScope(g.session)
    if (!mine) return fail("FORBIDDEN", "Insufficient permissions", 403)

    const url = new URL(req.url)
    const { page, pageSize, skip, take, search } = parseListParams(url, 20)
    const subjectId = url.searchParams.get("subjectId") ?? undefined
    const type = url.searchParams.get("type") ?? undefined

    const where: Prisma.QuestionBankWhereInput = {
      AND: [mine],
      ...(subjectId ? { subjectId } : {}),
      ...(type ? { type } : {}),
      ...(search ? { OR: [{ text: { contains: search } }, { textAr: { contains: search } }] } : {}),
    }

    const [total, rows] = await Promise.all([
      db.questionBank.count({ where }),
      db.questionBank.findMany({
        where,
        orderBy: { id: "desc" },
        skip,
        take,
        include: { subject: { select: { id: true, name: true, nameAr: true } }, _count: { select: { examQuestions: true } } },
      }),
    ])

    return ok({
      items: rows.map((q) => ({
        id: q.id,
        type: q.type,
        text: q.text,
        textAr: q.textAr,
        options: q.options ? (JSON.parse(q.options) as string[]) : [],
        correctAnswer: q.correctAnswer,
        points: q.points,
        difficulty: q.difficulty,
        practiceAllowed: q.practiceAllowed,
        usedInExam: q._count.examQuestions > 0,
        subject: q.subject ? { id: q.subject.id, name: q.subject.name, nameAr: q.subject.nameAr } : null,
      })),
      meta: listMeta(total, { page, pageSize }),
    })
  })
}

/** POST /api/v1/question-bank — add a question (exams:manage). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    if (body.type === "MCQ" || body.type === "TRUE_FALSE") {
      if (!body.options || body.options.length < 2) {
        return fail("VALIDATION_ERROR", "Choice questions need at least two options", 422)
      }
      const idx = Number(body.correctAnswer)
      if (body.correctAnswer === undefined || body.correctAnswer === null || !Number.isInteger(idx) || idx < 0 || idx >= body.options.length) {
        return fail("VALIDATION_ERROR", "correctAnswer must be the index of the correct option", 422)
      }
    }
    if (body.type === "SHORT_ANSWER" && !body.correctAnswer) {
      return fail("VALIDATION_ERROR", "Short-answer questions need a model answer", 422)
    }
    if (body.subjectId) {
      const subject = await db.subject.findUnique({ where: { id: body.subjectId }, select: { id: true } })
      if (!subject) return fail("NOT_FOUND", "Subject not found", 404)
    }

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const created = await db.questionBank.create({
      data: {
        schoolId: school.id,
        subjectId: body.subjectId || null,
        type: body.type,
        text: body.text,
        textAr: body.textAr || null,
        options: body.options && body.options.length > 0 ? JSON.stringify(body.options) : null,
        correctAnswer: body.correctAnswer || null,
        points: body.points,
        difficulty: body.difficulty ?? null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "QuestionBank",
      entityId: created.id,
      meta: { type: body.type, subjectId: body.subjectId ?? null },
      ip: getClientIp(req),
    })

    return ok({ id: created.id }, 201)
  })
}
