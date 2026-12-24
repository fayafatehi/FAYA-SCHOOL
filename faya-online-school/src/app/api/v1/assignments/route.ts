import { z } from "zod"
import { Prisma } from "@prisma/client"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { isoDateTime } from "@/lib/validation"
import {
  PORTAL_ADMIN_ROLES,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getStudentScope,
  getParentChildren,
  isChildOfParent,
  isLateSubmission,
} from "@/lib/portal"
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
 * Permission gate with portal fallback. PARENT (and some admin roles) do not
 * hold "assignments:read" in rbac.ts, so a plain guard would lock them out of
 * their own children's assignments. When the permission check denies but the
 * session is a STUDENT, PARENT or admin-family user, we proceed with scoped
 * portal logic instead; any other denied role receives the guard's response.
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

interface SubmissionView {
  status: string
  submittedAt: Date | null
  late: boolean
  score: number | null
  feedback: string | null
  content: string | null
  fileUrl: string | null
}

function viewSubmission(
  sub: {
    status: string
    submittedAt: Date | null
    score: number | null
    feedback: string | null
    content: string | null
    fileUrl: string | null
  } | undefined,
  dueDate: Date | null,
): SubmissionView | null {
  if (!sub) return null
  return {
    status: sub.status,
    submittedAt: sub.submittedAt,
    late: sub.submittedAt ? isLateSubmission(dueDate, sub.submittedAt) : false,
    score: sub.score,
    feedback: sub.feedback,
    // Included so the student UI can prefill a resubmission.
    content: sub.content,
    fileUrl: sub.fileUrl,
  }
}

const createSchema = z.object({
  classRoomId: z.string().min(1),
  subjectId: z.string().min(1),
  title: z.string().trim().min(1).max(150),
  titleAr: z.string().trim().max(150).optional(),
  description: z.string().trim().max(2000).optional(),
  dueDate: isoDateTime.optional(),
  maxScore: z.number().int().min(1).max(1000).optional(),
})

/** GET /api/v1/assignments?classRoomId&studentId&upcoming=1 — role-scoped list. */
export async function GET(req: Request) {
  return handle(async () => {
    const access = await portalAccess(req, "assignments:read")
    if (!access.ok) return access.response
    const g: SessionPayload = access.session

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId") ?? undefined
    const studentIdParam = url.searchParams.get("studentId") ?? undefined
    const upcoming = url.searchParams.get("upcoming") === "1"
    const kind = viewerKind(g.roles)

    const filters: Prisma.AssignmentWhereInput[] = []
    if (classRoomId) filters.push({ classRoomId })
    if (upcoming) filters.push({ dueDate: { gte: new Date() } })

    // Submissions to inline for portal viewers (students see their own,
    // parents see all of their children's).
    let submissionStudentIds: string[] | null = null
    let children: Awaited<ReturnType<typeof getParentChildren>> = []

    let scopeWhere: Prisma.AssignmentWhereInput = {}
    // R7: families never see DRAFT homework — students and parents only ever
    // receive published (or closed) assignments.
    const familyStatusFilter: Prisma.AssignmentWhereInput = { status: { not: "DRAFT" } }
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const myClassIds = await getTeacherClassRoomIds(employee.id)
      scopeWhere = { OR: [{ teacherId: employee.id }, { classRoomId: { in: myClassIds } }] }
    } else if (kind === "STUDENT") {
      const scope = await getStudentScope(g.sub)
      if (!scope?.classRoomId) return ok({ items: [] })
      scopeWhere = { AND: [{ classRoomId: scope.classRoomId }, familyStatusFilter] }
      submissionStudentIds = [scope.studentId]
    } else if (kind === "PARENT") {
      const kids = await getParentChildren(g.sub)
      if (studentIdParam && !isChildOfParent(kids, studentIdParam)) {
        return fail("FORBIDDEN", "Not your child", 403)
      }
      children = studentIdParam ? kids.filter((c) => c.studentId === studentIdParam) : kids
      const classIds = [...new Set(children.map((c) => c.classRoomId).filter((v): v is string => !!v))]
      if (classIds.length === 0) return ok({ items: [] })
      scopeWhere = { AND: [{ classRoomId: { in: classIds } }, familyStatusFilter] }
      submissionStudentIds = children.map((c) => c.studentId)
    } else if (kind !== "ADMIN") {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const include: Prisma.AssignmentInclude = {
      classRoom: { select: { id: true, name: true, nameAr: true } },
      subject: { select: { id: true, name: true, nameAr: true } },
      teacher: { select: { fullName: true } },
      _count: { select: { submissions: true } },
      submissions: submissionStudentIds ? { where: { studentId: { in: submissionStudentIds } } } : false,
    }

    const rows = await db.assignment.findMany({
      where: { AND: [scopeWhere, ...filters] },
      include,
    })

    // dueDate ascending with nulls last (computed outside SQL so the null
    // ordering is deterministic across databases).
    rows.sort((a, b) => {
      if (!a.dueDate && !b.dueDate) return 0
      if (!a.dueDate) return 1
      if (!b.dueDate) return -1
      return a.dueDate.getTime() - b.dueDate.getTime()
    })

    const canManage = kind === "ADMIN" || kind === "TEACHER"

    return ok({
      items: rows.map((a) => {
        const base = {
          id: a.id,
          title: a.title,
          titleAr: a.titleAr,
          description: a.description,
          dueDate: a.dueDate,
          maxScore: a.maxScore,
          status: a.status,
          classRoom: { id: a.classRoom.id, name: a.classRoom.name, nameAr: a.classRoom.nameAr },
          subject: { id: a.subject.id, name: a.subject.name, nameAr: a.subject.nameAr },
          teacherName: a.teacher?.fullName ?? null,
          submissionCount: a._count.submissions,
          canManage,
          canGrade: canManage,
        }
        if (kind === "STUDENT") {
          return { ...base, mySubmission: viewSubmission(a.submissions[0], a.dueDate) }
        }
        if (kind === "PARENT") {
          const classChildren = children.filter((c) => c.classRoomId === a.classRoomId)
          return {
            ...base,
            mySubmissions: classChildren.map((c) => {
              const sub = a.submissions.find((s) => s.studentId === c.studentId)
              return {
                studentId: c.studentId,
                status: sub?.status ?? "PENDING",
                submittedAt: sub?.submittedAt ?? null,
                late: sub?.submittedAt ? isLateSubmission(a.dueDate, sub.submittedAt) : false,
                score: sub?.score ?? null,
                feedback: sub?.feedback ?? null,
              }
            }),
          }
        }
        return base
      }),
    })
  })
}

/** POST /api/v1/assignments — teachers (own class+subject) and admins. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "assignments:manage")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const kind = viewerKind(g.session.roles)

    const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId } })
    if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)

    let teacherId: string | null = null
    if (kind === "TEACHER") {
      const employee = await getTeacherEmployee(g.session.sub)
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const myClassIds = await getTeacherClassRoomIds(employee.id)
      if (!myClassIds.includes(body.classRoomId)) {
        return fail("FORBIDDEN", "You can only create assignments for your own classes", 403)
      }
      const teaches = await db.classSubject.findFirst({
        where: { classRoomId: body.classRoomId, subjectId: body.subjectId, teacherId: employee.id },
      })
      if (!teaches) return fail("FORBIDDEN", "You do not teach this subject in this class", 403)
      teacherId = employee.id
    } else if (kind === "ADMIN") {
      const subject = await db.subject.findUnique({ where: { id: body.subjectId } })
      if (!subject) return fail("NOT_FOUND", "Subject not found", 404)
    } else {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const school = await db.school.findFirst()
    if (!school) return fail("NOT_FOUND", "School not configured", 500)

    const assignment = await db.assignment.create({
      data: {
        schoolId: school.id,
        classRoomId: body.classRoomId,
        subjectId: body.subjectId,
        teacherId,
        title: body.title,
        titleAr: body.titleAr || null,
        description: body.description || null,
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
        maxScore: body.maxScore ?? 100,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Assignment",
      entityId: assignment.id,
      meta: { classRoomId: body.classRoomId, subjectId: body.subjectId },
      ip: getClientIp(req),
    })

    return ok({ id: assignment.id }, 201)
  })
}
