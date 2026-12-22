// Single report card: teacher comment and publication control (P6-13/P6-15).
// Publishing stamps publishedAt so students and parents can see the card.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"
import { letterFromPct, gpaFromPct, weightedAverage } from "@/lib/grading"

const patchSchema = z.object({
  comment: z.string().trim().max(1000).nullable().optional(),
  publish: z.boolean().optional(),
})

/** PATCH /api/v1/report-cards/[id] — comment and/or publish state. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const card = await db.reportCard.findUnique({
      where: { id },
      include: { student: { select: { id: true, currentClassRoomId: true } } },
    })
    if (!card) return fail("NOT_FOUND", "Report card not found", 404)

    // grades:manage is also held by TEACHER — scope them to their classes.
    if (!hasPortalAdminRole(g.session.roles)) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const classRoomId = card.student.currentClassRoomId
      if (!classRoomId || !classIds.includes(classRoomId)) {
        return fail("FORBIDDEN", "Student is not in one of your classes", 403)
      }
    }

    const body = patchSchema.parse(await req.json())
    const updated = await db.reportCard.update({
      where: { id },
      data: {
        comment: body.comment !== undefined ? body.comment || null : undefined,
        publishedAt: body.publish === undefined ? undefined : body.publish ? (card.publishedAt ?? new Date()) : null,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "ReportCard",
      entityId: id,
      meta: { publish: body.publish ?? null, fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, publishedAt: updated.publishedAt })
  })
}

/** GET /api/v1/report-cards/[id] — one card with subject lines (access-scoped). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "grades:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const card = await db.reportCard.findUnique({
      where: { id },
      include: {
        term: { select: { id: true, name: true, nameAr: true } },
        student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true, currentClassRoomId: true } },
      },
    })
    if (!card) return fail("NOT_FOUND", "Report card not found", 404)

    const roles = g.session.roles
    const isAdmin = hasPortalAdminRole(roles)
    const isTeacher = roles.includes("TEACHER")

    if (roles.includes("STUDENT")) {
      const own = await db.student.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
      if (!own || own.id !== card.studentId) return fail("FORBIDDEN", "Students can only view their own report cards", 403)
    } else if (isTeacher && !isAdmin) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      const classRoomId = card.student.currentClassRoomId
      if (!classRoomId || !classIds.includes(classRoomId)) return fail("FORBIDDEN", "Student is not in one of your classes", 403)
    } else if (!isAdmin) {
      const children = await db.studentGuardian.findMany({
        where: { guardian: { userId: g.session.sub } },
        select: { studentId: true },
      })
      if (!children.some((c) => c.studentId === card.studentId)) return fail("FORBIDDEN", "Student is not your child", 403)
    }

    // Students and parents only receive published cards.
    if (!isTeacher && !isAdmin && !card.publishedAt) {
      return fail("FORBIDDEN", "Report card is not published yet", 403)
    }

    const records = await db.gradeRecord.findMany({
      where: { studentId: card.studentId, termId: card.termId },
      include: { classSubject: { select: { id: true, weights: true, subject: { select: { name: true, nameAr: true } } } } },
    })

    const bySubject = new Map<
      string,
      {
        name: string
        nameAr: string | null
        weights: Record<string, number> | null
        records: { type: string; score: number; maxScore: number }[]
      }
    >()
    for (const r of records) {
      const agg = bySubject.get(r.classSubjectId) ?? {
        name: r.classSubject.subject.name,
        nameAr: r.classSubject.subject.nameAr,
        weights: r.classSubject.weights ? (JSON.parse(r.classSubject.weights) as Record<string, number>) : null,
        records: [],
      }
      agg.records.push({ type: r.type, score: r.score, maxScore: r.maxScore })
      bySubject.set(r.classSubjectId, agg)
    }

    const lines = [...bySubject.entries()].map(([classSubjectId, agg]) => {
      const average = Math.round(weightedAverage(agg.records, agg.weights) * 10) / 10
      return {
        classSubjectId,
        subject: { name: agg.name, nameAr: agg.nameAr },
        recordCount: agg.records.length,
        weighted: !!agg.weights,
        average,
        letter: letterFromPct(average),
      }
    })

    return ok({
      id: card.id,
      term: card.term,
      student: card.student,
      totalScore: card.totalScore,
      average: card.average,
      rank: card.rank,
      gpa: gpaFromPct(card.average),
      letter: letterFromPct(card.average),
      comment: card.comment,
      publishedAt: card.publishedAt,
      lines,
    })
  })
}
