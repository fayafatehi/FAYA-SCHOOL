// Result publication controls + re-examination (Phase 6):
//  - publish/unpublish grades to students & parents;
//  - reopen an exam for a retake: results are unpublished and students can
//    start a fresh attempt (attemptNo + 1); final scores keep every attempt
//    and the best attempt is what portals display.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { assertExamManage } from "@/lib/exams"

const actionSchema = z.object({
  action: z.enum(["publish", "unpublish", "reopen"]),
})

/** POST /api/v1/exams/[id]/publish — publication and re-exam control. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const exam = await db.exam.findUnique({ where: { id } })
    if (!exam) return fail("NOT_FOUND", "Exam not found", 404)
    if (!(await assertExamManage(g.session, exam))) return fail("FORBIDDEN", "You cannot manage this exam", 403)

    const body = actionSchema.parse(await req.json())

    if (body.action === "publish") {
      // Only graded attempts with a score become visible.
      const res = await db.examResult.updateMany({
        where: { examId: id, status: "GRADED", score: { not: null } },
        data: { published: true },
      })
      await db.exam.update({ where: { id }, data: { status: "CLOSED" } })
      await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Exam", entityId: id, meta: { action: "publish", count: res.count }, ip: getClientIp(req) })
      return ok({ action: "publish", published: res.count })
    }

    if (body.action === "unpublish") {
      const res = await db.examResult.updateMany({ where: { examId: id }, data: { published: false } })
      await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Exam", entityId: id, meta: { action: "unpublish", count: res.count }, ip: getClientIp(req) })
      return ok({ action: "unpublish", unpublished: res.count })
    }

    // reopen: hide results and allow a fresh attempt per student.
    await db.examResult.updateMany({ where: { examId: id }, data: { published: false } })
    await db.exam.update({ where: { id }, data: { status: "PUBLISHED" } })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "Exam", entityId: id, meta: { action: "reopen" }, ip: getClientIp(req) })
    return ok({ action: "reopen", reopened: true })
  })
}
