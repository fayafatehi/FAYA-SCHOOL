// Exam detail: managers see questions and result stats; students/parents see
// their own (published) result summary. Settings updates and deletion are
// limited to staff with manage rights (assertExamManage in lib/exams.ts).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { examPortalAccess, viewerKind, assertExamManage } from "@/lib/exams"
import { studentsInClass } from "@/lib/exam-attempt"
import { ownStudentIds } from "@/lib/student-access"

const patchSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  titleAr: z.string().trim().max(150).nullable().optional(),
  type: z.enum(["QUIZ", "MIDTERM", "FINAL", "PRACTICE"]).optional(),
  examDate: z.coerce.date().optional(),
  closesAt: z.coerce.date().optional(),
  maxAttempts: z.number().int().min(1).max(50).optional(),
  durationMin: z.number().int().min(5).max(300).optional(),
  totalScore: z.number().int().min(1).max(1000).optional(),
  status: z.enum(["DRAFT", "SCHEDULED", "PUBLISHED", "CLOSED"]).optional(),
  shuffleQuestions: z.boolean().optional(),
  shuffleOptions: z.boolean().optional(),
})

/** GET /api/v1/exams/[id] — role-scoped exam detail. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const access = await examPortalAccess(req, "exams:read")
    if (!access.ok) return access.response
    const session = access.session
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({
      where: { id },
      include: {
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { id: true, name: true, nameAr: true } },
        term: { select: { id: true, name: true } },
        questions: {
          orderBy: { orderIndex: "asc" },
          include: { questionBank: { select: { id: true, type: true, text: true, textAr: true, points: true } } },
        },
      },
    })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)

    const kind = viewerKind(session.roles)
    const canManage = await assertExamManage(session, exam)

    if (kind === "STUDENT" || kind === "PARENT") {
      // The exam must belong to the student's class, or be one they already
      // sat. A parent of several children can name one with ?studentId.
      const own = await ownStudentIds({ sub: session.sub, roles: [kind] })
      if (own.length === 0) return fail("FORBIDDEN", "No student profile linked", 403)
      const asked = new URL(req.url).searchParams.get("studentId")
      if (asked && !own.includes(asked)) return fail("FORBIDDEN", "Not your child", 403)
      const sat = await db.examResult.findMany({ where: { examId: id, studentId: { in: own } }, select: { studentId: true } })
      const may = [...(await studentsInClass({ sub: session.sub, roles: [kind] }, exam.classRoomId)), ...sat.map((r) => r.studentId)]
      const studentId = asked ? may.find((m) => m === asked) : may[0]
      if (!studentId) return fail("FORBIDDEN", "This exam is for another class", 403)

      // Students/parents see scheduled/published/closed exams of their class
      // (CLOSED keeps published results reachable) — attempts are gated to
      // PUBLISHED separately.
      const visible = ["SCHEDULED", "PUBLISHED", "CLOSED"].includes(exam.status)
      if (!visible) return fail("FORBIDDEN", "Exam is not visible", 403)

      const results = await db.examResult.findMany({
        where: { examId: id, studentId },
        orderBy: { attemptNo: "desc" },
      })
      const best = results.filter((r) => r.published && r.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0] ?? null
      const active = results.find((r) => r.status === "IN_PROGRESS") ?? null
      return ok({
        exam: {
          id: exam.id,
          title: exam.title,
          titleAr: exam.titleAr,
          type: exam.type,
          examDate: exam.examDate,
          closesAt: exam.closesAt,
          maxAttempts: exam.maxAttempts,
          attemptsUsed: results.length,
          durationMin: exam.durationMin,
          totalScore: exam.totalScore,
          status: exam.status,
          shuffleQuestions: exam.shuffleQuestions,
          shuffleOptions: exam.shuffleOptions,
          classRoom: exam.classRoom,
          subject: exam.subject,
          term: exam.term,
          questionCount: exam.questions.length,
        },
        // No question payloads here — delivery happens through /attempt.
        results: results
          .filter((r) => r.published || r.status === "IN_PROGRESS")
          .map((r) => ({
            id: r.id,
            attemptNo: r.attemptNo,
            status: r.status,
            score: r.score,
            grade: r.grade,
            published: r.published,
            startedAt: r.startedAt,
            submittedAt: r.submittedAt,
          })),
        bestScore: best?.score ?? null,
        activeAttempt: active ? { attemptNo: active.attemptNo, startedAt: active.startedAt } : null,
        canManage: false,
      })
    }

    if (!canManage) return fail("FORBIDDEN", "Insufficient permissions", 403)

    const results = await db.examResult.findMany({ where: { examId: id } })
    const graded = results.filter((r) => r.status === "GRADED" && r.score !== null)
    const submitted = results.filter((r) => r.status === "SUBMITTED")
    const avg = graded.length ? graded.reduce((s, r) => s + (r.score ?? 0), 0) / graded.length : null

    return ok({
      exam: {
        id: exam.id,
        title: exam.title,
        titleAr: exam.titleAr,
        type: exam.type,
        examDate: exam.examDate,
        closesAt: exam.closesAt,
        maxAttempts: exam.maxAttempts,
        durationMin: exam.durationMin,
        totalScore: exam.totalScore,
        status: exam.status,
        shuffleQuestions: exam.shuffleQuestions,
        shuffleOptions: exam.shuffleOptions,
        classRoom: exam.classRoom,
        subject: exam.subject,
        term: exam.term,
        createdById: exam.createdById,
      },
      questions: exam.questions.map((q) => ({
        id: q.id,
        orderIndex: q.orderIndex,
        points: q.points,
        bank: q.questionBank
          ? { id: q.questionBank.id, type: q.questionBank.type, text: q.questionBank.text, textAr: q.questionBank.textAr }
          : null,
      })),
      stats: {
        attempts: results.length,
        submitted: submitted.length,
        graded: graded.length,
        pendingGrading: results.filter((r) => r.status === "SUBMITTED" && r.score === null).length,
        average: avg !== null ? Math.round(avg * 10) / 10 : null,
        publishedCount: results.filter((r) => r.published).length,
      },
      canManage: true,
    })
  })
}

/** PATCH /api/v1/exams/[id] — update settings / status (manage rights). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({ where: { id } })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)

    const body = patchSchema.parse(await req.json())
    const closesAt = body.closesAt ?? exam.closesAt
    if ((body.closesAt || body.examDate) && closesAt && closesAt <= (body.examDate ?? exam.examDate)) {
      return fail("VALIDATION_ERROR", "The closing time must be after the start", 422)
    }
    const updated = await db.exam.update({
      where: { id },
      data: {
        title: body.title,
        titleAr: body.titleAr !== undefined ? body.titleAr || null : undefined,
        type: body.type,
        examDate: body.examDate,
        closesAt: body.closesAt,
        maxAttempts: body.maxAttempts,
        durationMin: body.durationMin,
        totalScore: body.totalScore,
        status: body.status,
        shuffleQuestions: body.shuffleQuestions,
        shuffleOptions: body.shuffleOptions,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Exam",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/exams/[id] — only while no attempts exist. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({
      where: { id },
      include: { _count: { select: { results: true } } },
    })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)
    if (exam._count.results > 0) {
      return fail("IN_USE", "Exam has student attempts and cannot be deleted", 409)
    }

    await db.exam.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Exam",
      entityId: id,
      meta: { title: exam.title },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
