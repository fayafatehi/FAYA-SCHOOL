// Fix task 5 (gradebook feed) + review finding R3: PUBLISHED exam results and
// GRADED homework submissions flow into the gradebook as GradeRecords, so
// report cards built from the gradebook reflect them. The route only READS
// exam/submission data (exam attempts and grading flows stay untouched).
//
// R3 rules:
//  - a teacher feeds only the subjects they teach (classSubject.teacherId —
//    the same rule as POST /api/v1/grades); school management feeds the class;
//  - each source feeds exactly ONE row per student (the best published exam
//    attempt / the best graded submission) identified by a unique sourceKey
//    ("exam:<examId>:<studentId>" / "submission:<assignmentId>:<studentId>");
//    PRACTICE exams never feed;
//  - the source is NOT written to `note` — families can read notes;
//  - everything, reading included, happens in ONE transaction. The fed rows of
//    every subject the caller may feed are replaced, so a score goes away when
//    its exam is unpublished or its homework is ungraded, even when nothing
//    else is left to feed in that subject. Grades entered by hand (no
//    sourceKey, no fed: note) are never touched.
import type { Prisma } from "@prisma/client"
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { nextReference } from "@/lib/seq"
import { hasPortalAdminRole, getTeacherEmployee, getTeacherClassRoomIds } from "@/lib/portal"

const feedSchema = z.object({
  termId: z.string().min(1),
  classRoomId: z.string().min(1),
})

interface FedRow {
  termId: string
  classSubjectId: string
  studentId: string
  type: string
  score: number
  maxScore: number
  sourceKey: string
  enteredById: string | null
}

/** POST /api/v1/grades/feed — guard grades:manage, teachers scoped to their subjects. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "grades:manage")
    if (isGuardFailure(g)) return g.response

    const body = feedSchema.parse(await req.json())

    const term = await db.term.findUnique({ where: { id: body.termId }, select: { id: true, startDate: true, endDate: true } })
    if (!term) return fail("NOT_FOUND", "Term not found", 404)
    const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId }, select: { id: true } })
    if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)

    const isAdmin = hasPortalAdminRole(g.session.roles)
    const employee = await getTeacherEmployee(g.session.sub)
    const enteredById = employee?.id ?? null

    // R3: a teacher feeds only the subjects they teach (classSubject.teacherId,
    // the same rule as POST /api/v1/grades); school management feeds the class.
    // Everything else is skipped and reported.
    const classSubjects = await db.classSubject.findMany({ where: { classRoomId: body.classRoomId } })
    const ownSubjectIds = new Set(
      !isAdmin && employee ? classSubjects.filter((cs) => cs.teacherId === employee.id).map((cs) => cs.id) : classSubjects.map((cs) => cs.id)
    )
    if (!isAdmin) {
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      // Defense in depth: the class must be one the teacher is attached to.
      const classIds = await getTeacherClassRoomIds(employee.id)
      if (!classIds.includes(body.classRoomId)) {
        return fail("FORBIDDEN", "You can only feed grades for your own classes", 403)
      }
    }

    // The feed can be repeated safely, so a race on the unique sourceKey just
    // runs it again.
    const result = await nextReference(() =>
      db.$transaction((tx) => syncFedGrades(tx, { term, classRoomId: body.classRoomId, classSubjects, ownSubjectIds, enteredById }), {
        maxWait: 10_000,
        timeout: 30_000,
      })
    )

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "GradeRecord",
      entityId: body.classRoomId,
      meta: {
        action: "FEED",
        ...result,
        termId: body.termId,
        classRoomId: body.classRoomId,
      },
      ip: getClientIp(req),
    })

    return ok(result, 201)
  })
}

interface FeedScope {
  term: { id: string; startDate: Date; endDate: Date }
  classRoomId: string
  classSubjects: { id: string; subjectId: string }[]
  ownSubjectIds: Set<string>
  enteredById: string | null
}

/** Replaces the fed grades of the caller's subjects with what the exams and homework say now. */
async function syncFedGrades(tx: Prisma.TransactionClient, { term, classRoomId, classSubjects, ownSubjectIds, enteredById }: FeedScope) {
  // 1. Published exam results of this class and term (read-only on exams).
  //    PRACTICE exams never feed; each student keeps only their BEST
  //    published attempt per exam.
  const examResults = await tx.examResult.findMany({
    where: {
      published: true,
      score: { not: null },
      exam: { classRoomId, termId: term.id, type: { not: "PRACTICE" } },
    },
    include: { exam: { select: { id: true, type: true, subjectId: true, totalScore: true } } },
  })
  const bestExamScore = new Map<string, { studentId: string; score: number; exam: { id: string; type: string; subjectId: string; totalScore: number } }>()
  for (const r of examResults) {
    if (r.score === null) continue
    const key = `${r.exam.id}:${r.studentId}`
    const current = bestExamScore.get(key)
    if (!current || r.score > current.score) {
      bestExamScore.set(key, { studentId: r.studentId, score: r.score, exam: r.exam })
    }
  }

  // 2. Graded homework submissions whose assignment fell inside the term and
  //    is not back in draft; the best graded attempt per assignment and student.
  const gradedHomework = await tx.submission.findMany({
    where: {
      status: "GRADED",
      score: { not: null },
      assignment: { classRoomId, status: { not: "DRAFT" }, dueDate: { gte: term.startDate, lte: term.endDate } },
    },
    include: { assignment: { select: { id: true, subjectId: true, maxScore: true } } },
  })
  const bestHomeworkScore = new Map<string, { studentId: string; score: number; assignment: { id: string; subjectId: string; maxScore: number } }>()
  for (const s of gradedHomework) {
    if (s.score === null) continue
    const key = `${s.assignment.id}:${s.studentId}`
    const current = bestHomeworkScore.get(key)
    if (!current || s.score > current.score) {
      bestHomeworkScore.set(key, { studentId: s.studentId, score: s.score, assignment: s.assignment })
    }
  }

  const rows: FedRow[] = []
  let skipped = 0
  for (const { studentId, score, exam } of bestExamScore.values()) {
    const classSubjectId = classSubjects.find((cs) => cs.subjectId === exam.subjectId)?.id
    if (!classSubjectId) {
      skipped++
      continue
    }
    if (!ownSubjectIds.has(classSubjectId)) {
      skipped++ // another teacher's subject (R3)
      continue
    }
    rows.push({
      termId: term.id,
      classSubjectId,
      studentId,
      type: exam.type || "EXAM",
      score,
      maxScore: exam.totalScore || 100,
      sourceKey: `exam:${exam.id}:${studentId}`,
      enteredById,
    })
  }
  for (const { studentId, score, assignment } of bestHomeworkScore.values()) {
    const classSubjectId = classSubjects.find((cs) => cs.subjectId === assignment.subjectId)?.id
    if (!classSubjectId) {
      skipped++
      continue
    }
    if (!ownSubjectIds.has(classSubjectId)) {
      skipped++ // another teacher's subject (R3)
      continue
    }
    rows.push({
      termId: term.id,
      classSubjectId,
      studentId,
      type: "HOMEWORK",
      score,
      maxScore: assignment.maxScore || 100,
      sourceKey: `submission:${assignment.id}:${studentId}`,
      enteredById,
    })
  }

  // A source fed before keeps the date it first got, so feeding again does not
  // make old grades look recent. It may sit in another term or subject when
  // the homework's due date or subject was changed, and then it moves along.
  const sourceKeys = rows.map((r) => r.sourceKey)
  const before = await tx.gradeRecord.findMany({ where: { sourceKey: { in: sourceKeys } }, select: { sourceKey: true, createdAt: true } })
  const firstFed = new Map(before.map((r) => [r.sourceKey, r.createdAt]))
  const { count: removed } = await tx.gradeRecord.deleteMany({
    where: {
      OR: [
        { sourceKey: { in: sourceKeys } },
        // Old rows fed before sourceKey existed carry a "fed:" note.
        {
          termId: term.id,
          classSubjectId: { in: [...ownSubjectIds] },
          OR: [{ sourceKey: { not: null } }, { note: { startsWith: "fed:" } }],
        },
      ],
    },
  })
  const now = new Date()
  if (rows.length > 0) await tx.gradeRecord.createMany({ data: rows.map((r) => ({ ...r, createdAt: firstFed.get(r.sourceKey) ?? now })) })
  return { fed: rows.length, exams: bestExamScore.size, homework: bestHomeworkScore.size, removed, skipped }
}
