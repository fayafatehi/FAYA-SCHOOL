import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  PORTAL_ADMIN_ROLES,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
  isChildOfParent,
} from "@/lib/portal"
import { DEFAULT_OPEN_MS } from "@/lib/exam-attempt"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set<string>(PORTAL_ADMIN_ROLES)

type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/**
 * Permission gate with portal fallback: PARENT does not hold "exams:read" in
 * rbac.ts, so a denied permission check falls back to scoped portal logic for
 * STUDENT/PARENT/admin-family sessions; everyone else gets the guard denial.
 */
async function portalAccess(req: Request, permission: string) {
  const g = await guard(req, permission)
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  const roles = s.session.roles
  if (!roles.includes("STUDENT") && !roles.includes("PARENT") && !roles.some((r) => ADMIN_ROLES.has(r))) {
    return { ok: false as const, response: g.response }
  }
  return { ok: true as const, session: s.session }
}

/** GET /api/v1/exams?termId?&classRoomId?&studentId? — role-scoped exam schedule. */
export async function GET(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "exams:read")
    if (!access.ok) return access.response
    const session: SessionPayload = access.session
    const viewer = viewerKind(session.roles)

    const url = new URL(req.url)
    const termId = url.searchParams.get("termId")
    const classRoomId = url.searchParams.get("classRoomId")
    const studentId = url.searchParams.get("studentId")

    const where: {
      termId?: string
      classRoomId?: string
      classRoomIdIn?: { in: string[] }
      statusIn?: { in: string[] }
    } = {}
    const scoped = where as Record<string, unknown>
    let ownStudentId: string | null = null

    if (termId) scoped.termId = termId
    if (classRoomId) scoped.classRoomId = classRoomId

    if (viewer === "ADMIN") {
      // admins see everything (filters above still apply)
    } else if (viewer === "TEACHER") {
      const employee = await getTeacherEmployee(session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const myClasses = await getTeacherClassRoomIds(employee.id)
      if (myClasses.length === 0) return ok({ items: [] })
      scoped.OR = [{ classRoomId: { in: myClasses } }]
    } else if (viewer === "STUDENT") {
      const scope = await getStudentScope(session.sub)
      if (!scope || !scope.classRoomId) return ok({ items: [] })
      ownStudentId = scope.studentId
      scoped.classRoomId = scope.classRoomId
      // CLOSED exams stay listed so published results remain visible.
      scoped.status = { in: ["SCHEDULED", "PUBLISHED", "CLOSED"] }
    } else if (viewer === "PARENT") {
      const children = await getParentChildren(session.sub)
      if (studentId) {
        if (!isChildOfParent(children, studentId)) return fail("FORBIDDEN", "Not your child", 403)
        const child = children.find((c) => c.studentId === studentId)
        if (!child?.classRoomId) return ok({ items: [] })
        scoped.classRoomId = child.classRoomId
      } else {
        const classIds = children.map((c) => c.classRoomId).filter((id): id is string => Boolean(id))
        if (classIds.length === 0) return ok({ items: [] })
        scoped.classRoomId = { in: classIds }
      }
      scoped.status = { in: ["SCHEDULED", "PUBLISHED", "CLOSED"] }
    } else {
      return fail("FORBIDDEN", "Not allowed", 403)
    }

    const exams = await db.exam.findMany({
      where: scoped as never,
      include: {
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { name: true, nameAr: true } },
      },
      orderBy: { examDate: "asc" },
      take: 100,
    })

    // A student's list also says how many attempts are used.
    const used = new Map<string, number>()
    if (ownStudentId) {
      const rows = await db.examResult.groupBy({ by: ["examId"], where: { studentId: ownStudentId }, _count: { _all: true } })
      for (const r of rows) used.set(r.examId, r._count._all)
    }

    return ok({
      items: exams.map((e) => ({
        id: e.id,
        title: e.title,
        titleAr: e.titleAr,
        type: e.type,
        examDate: e.examDate,
        closesAt: e.closesAt,
        durationMin: e.durationMin,
        maxAttempts: e.maxAttempts,
        ...(ownStudentId ? { attemptsUsed: used.get(e.id) ?? 0 } : {}),
        totalScore: e.totalScore,
        status: e.status,
        classRoom: { id: e.classRoom.id, name: e.classRoom.name, nameAr: e.classRoom.nameAr },
        subject: { name: e.subject.name, nameAr: e.subject.nameAr },
      })),
    })
  })
}

const createSchema = z.object({
  termId: z.string().min(1),
  classRoomId: z.string().min(1),
  subjectId: z.string().min(1),
  title: z.string().trim().min(1).max(150),
  titleAr: z.string().trim().max(150).optional(),
  type: z.enum(["QUIZ", "MIDTERM", "FINAL", "PRACTICE"]).default("QUIZ"),
  examDate: z.coerce.date(),
  /** Left out, the exam closes 24 hours after its start. */
  closesAt: z.coerce.date().optional(),
  maxAttempts: z.number().int().min(1).max(50).default(1),
  durationMin: z.number().int().min(5).max(300).default(60),
  totalScore: z.number().int().min(1).max(1000).default(100),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  status: z.enum(["DRAFT", "SCHEDULED", "PUBLISHED"]).default("SCHEDULED"),
  questionIds: z.array(z.string().min(1)).max(100).optional(),
})

/** POST /api/v1/exams — create an exam (and optionally attach bank questions). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "exams:manage")
    if (isGuardFailure(g)) return g.response
    const session = g.session
    const kind = viewerKind(session.roles)

    const body = createSchema.parse(await req.json())
    const closesAt = body.closesAt ?? new Date(body.examDate.getTime() + DEFAULT_OPEN_MS)
    if (closesAt <= body.examDate) return fail("VALIDATION_ERROR", "The closing time must be after the start", 422)

    const [term, classRoom, subject] = await Promise.all([
      db.term.findUnique({ where: { id: body.termId }, select: { id: true } }),
      db.classRoom.findUnique({ where: { id: body.classRoomId }, select: { id: true } }),
      db.subject.findUnique({ where: { id: body.subjectId }, select: { id: true } }),
    ])
    if (!term) return fail("NOT_FOUND", "Term not found", 404)
    if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)
    if (!subject) return fail("NOT_FOUND", "Subject not found", 404)

    // Teachers may only create exams for their own class+subject.
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const teaches = await db.classSubject.findFirst({
        where: { classRoomId: body.classRoomId, subjectId: body.subjectId, teacherId: employee.id },
        select: { id: true },
      })
      if (!teaches) return fail("FORBIDDEN", "You can only create exams for your own class subjects", 403)
    } else if (kind !== "ADMIN") {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    // Validate attached questions come from this school's bank.
    let questions: { questionBankId: string; orderIndex: number; points: number }[] = []
    if (body.questionIds && body.questionIds.length > 0) {
      const bank = await db.questionBank.findMany({ where: { id: { in: body.questionIds } } })
      if (bank.length !== body.questionIds.length) return fail("NOT_FOUND", "One or more questions were not found", 404)
      const pointsTotal = bank.reduce((sum, q) => sum + q.points, 0)
      questions = body.questionIds.map((id, i) => ({ questionBankId: id, orderIndex: i, points: bank.find((q) => q.id === id)?.points ?? 1 }))
      // Keep the exam total in sync with the attached question points.
      if (pointsTotal > 0) body.totalScore = pointsTotal
    }

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const exam = await db.exam.create({
      data: {
        schoolId: school.id,
        termId: body.termId,
        classRoomId: body.classRoomId,
        subjectId: body.subjectId,
        title: body.title,
        titleAr: body.titleAr || null,
        type: body.type,
        examDate: body.examDate,
        closesAt,
        maxAttempts: body.maxAttempts,
        durationMin: body.durationMin,
        totalScore: body.totalScore,
        status: body.status,
        shuffleQuestions: body.shuffleQuestions,
        shuffleOptions: body.shuffleOptions,
        createdById: session.sub,
        questions: { create: questions },
      },
    })

    await logAudit({
      userId: session.sub,
      action: "CREATE",
      entity: "Exam",
      entityId: exam.id,
      meta: { termId: body.termId, classRoomId: body.classRoomId, subjectId: body.subjectId, questionCount: questions.length },
      ip: getClientIp(req),
    })

    return ok({ id: exam.id }, 201)
  })
}
