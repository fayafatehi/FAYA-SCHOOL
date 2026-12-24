// Which bank questions students may meet in practice quizzes.
//
// GET   /api/v1/question-bank/practice — choice questions with their switch
// PATCH /api/v1/question-bank/practice — { questionId, practiceAllowed }
//
// Exam managers handle every question; a teacher handles the subjects they
// teach. A question used in an exam cannot be turned on. Answers are left out.
import { z } from "zod"
import type { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import type { SessionPayload } from "@/lib/auth/session"
import { getTeacherClassSubjects, getTeacherEmployee } from "@/lib/portal"
import { hasPermission } from "@/lib/rbac"

/** Questions this user may switch, or null when they may switch none. */
async function manageableQuestions(session: SessionPayload): Promise<Prisma.QuestionBankWhereInput | null> {
  if (hasPermission(session.perms, "exams:manage")) return {}
  if (!session.roles.includes("TEACHER")) return null
  const employee = await getTeacherEmployee(session.sub)
  if (!employee) return null
  const taught = await getTeacherClassSubjects(employee.id)
  return { schoolId: employee.schoolId, subjectId: { in: taught.map((cs) => cs.subject.id) } }
}

/** GET /api/v1/question-bank/practice */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "exams:read")
    if (isGuardFailure(g)) return g.response
    const mine = await manageableQuestions(g.session)
    if (!mine) return fail("FORBIDDEN", "Only teachers and exam managers can choose practice questions", 403)

    const rows = await db.questionBank.findMany({
      where: { AND: [mine, { type: "MCQ" }] },
      orderBy: [{ subjectId: "asc" }, { id: "desc" }],
      take: 200,
      select: {
        id: true,
        text: true,
        textAr: true,
        points: true,
        practiceAllowed: true,
        subject: { select: { id: true, name: true, nameAr: true } },
        _count: { select: { examQuestions: true } },
      },
    })
    return ok({ items: rows.map(({ _count, ...q }) => ({ ...q, usedInExam: _count.examQuestions > 0 })) })
  })
}

const patchSchema = z.object({ questionId: z.string().min(1), practiceAllowed: z.boolean() })

/** PATCH /api/v1/question-bank/practice */
export async function PATCH(req: Request) {
  return handle(async () => {
    const g = await guard(req, "exams:read")
    if (isGuardFailure(g)) return g.response
    const mine = await manageableQuestions(g.session)
    if (!mine) return fail("FORBIDDEN", "Only teachers and exam managers can choose practice questions", 403)

    const body = patchSchema.parse(await req.json())
    const question = await db.questionBank.findFirst({
      where: { AND: [mine, { id: body.questionId }] },
      select: { id: true, type: true, _count: { select: { examQuestions: true } } },
    })
    if (!question) return fail("NOT_FOUND", "Question not found among the subjects you teach", 404)
    if (body.practiceAllowed) {
      if (question.type !== "MCQ") return fail("VALIDATION_ERROR", "Practice quizzes use multiple-choice questions only", 422)
      if (question._count.examQuestions > 0) {
        return fail("IN_USE", "This question is used in an exam, so it cannot be used for practice", 409)
      }
    }

    await db.questionBank.update({ where: { id: question.id }, data: { practiceAllowed: body.practiceAllowed } })
    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "QuestionBank",
      entityId: question.id,
      meta: { practiceAllowed: body.practiceAllowed },
      ip: getClientIp(req),
    })
    return ok({ id: question.id, practiceAllowed: body.practiceAllowed })
  })
}
