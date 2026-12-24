// Fix task 5 (gradebook feed): PUBLISHED exam results and GRADED homework
// submissions flow into the gradebook as GradeRecords, so report cards built
// from the gradebook reflect them. The route only READS exam/submission data
// (exam attempts and grading flows stay untouched) and writes GradeRecords
// tagged with a provenance note (`fed:exam:<id>` / `fed:submission:<id>`) —
// re-running replaces exactly those rows, so manual grades are never touched.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"

const feedSchema = z.object({
  termId: z.string().min(1),
  classRoomId: z.string().min(1),
})

/** POST /api/v1/grades/feed — guard grades:manage, teachers scoped to their classes. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response

    const body = feedSchema.parse(await req.json())

    const term = await db.term.findUnique({ where: { id: body.termId }, select: { id: true, startDate: true, endDate: true } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)
    const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId }, select: { id: true } })
    if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)

    // grades:manage is also held by TEACHER — scope them to their classes.
    if (!hasPortalAdminRole(g.session.roles)) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const classIds = await getTeacherClassRoomIds(employee.id)
      if (!classIds.includes(body.classRoomId)) {
        return fail("FORBIDDEN", "You can only feed grades for your own classes", 403)
      }
    }

    const enteredById = (await getTeacherEmployee(g.session.sub))?.id ?? null

    // classSubject lookup: a subject of this class may not have a
    // classSubject row — those sources are skipped and reported.
    const classSubjects = await db.classSubject.findMany({ where: { classRoomId: body.classRoomId } })
    const csBySubject = new Map(classSubjects.map((cs) => [cs.subjectId, cs.id]))

    // 1. Published exam results of this class and term (read-only on exams).
    const examResults = await db.examResult.findMany({
      where: { published: true, score: { not: null }, exam: { classRoomId: body.classRoomId, termId: body.termId } },
      include: { exam: { select: { id: true, type: true, subjectId: true, totalScore: true } } },
    })

    // 2. Graded homework submissions whose assignment fell inside the term.
    const gradedHomework = await db.submission.findMany({
      where: {
        status: "GRADED",
        score: { not: null },
        assignment: { classRoomId: body.classRoomId, dueDate: { gte: term.startDate, lte: term.endDate } },
      },
      include: { assignment: { select: { id: true, subjectId: true, maxScore: true } } },
    })

    const rows: {
      termId: string
      classSubjectId: string
      studentId: string
      type: string
      score: number
      maxScore: number
      note: string
      enteredById: string | null
    }[] = []
    let skipped = 0
    for (const r of examResults) {
      const classSubjectId = csBySubject.get(r.exam.subjectId)
      if (!classSubjectId || r.score === null) {
        skipped++
        continue
      }
      rows.push({
        termId: body.termId,
        classSubjectId,
        studentId: r.studentId,
        type: r.exam.type || "EXAM",
        score: r.score,
        maxScore: r.exam.totalScore || 100,
        note: `fed:exam:${r.id}`,
        enteredById,
      })
    }
    for (const s of gradedHomework) {
      const classSubjectId = csBySubject.get(s.assignment.subjectId)
      if (!classSubjectId || s.score === null) {
        skipped++
        continue
      }
      rows.push({
        termId: body.termId,
        classSubjectId,
        studentId: s.studentId,
        type: "HOMEWORK",
        score: s.score,
        maxScore: s.assignment.maxScore || 100,
        note: `fed:submission:${s.id}`,
        enteredById,
      })
    }

    // Idempotent sync: replace exactly the previously-fed rows (identified by
    // their provenance note) — manual grade records are never touched.
    const fedNotes = rows.map((r) => r.note)
    await db.gradeRecord.deleteMany({ where: { termId: body.termId, note: { in: fedNotes } } })
    if (rows.length > 0) await db.gradeRecord.createMany({ data: rows })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "GradeRecord",
      entityId: body.classRoomId,
      meta: { action: "FEED", exams: examResults.length, homework: gradedHomework.length, fed: rows.length, skipped, termId: body.termId, classRoomId: body.classRoomId },
      ip: getClientIp(req),
    })

    return ok({ fed: rows.length, exams: examResults.length, homework: gradedHomework.length, skipped }, 201)
  })
}
