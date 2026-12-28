import { z } from "zod"
import type { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  PORTAL_ADMIN_ROLES,
  getTeacherEmployee,
  getTeacherClassRoomIds,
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
 * "assignments:grade" is held by TEACHER only; admin-family roles reach the
 * same endpoint through a session-only fallback. Everyone else gets the guard
 * response.
 */
async function graderAccess(req: Request) {
  const g = await guard(req, "assignments:grade")
  if (!isGuardFailure(g)) return { ok: true as const, session: g.session }
  const s = await guard(req)
  if (isGuardFailure(s)) return { ok: false as const, response: g.response }
  if (!s.session.roles.some((r) => ADMIN_ROLES.has(r))) return { ok: false as const, response: g.response }
  return { ok: true as const, session: s.session }
}

/** Teachers may grade only classes they teach (homeroom or classSubjects). */
async function assertCanGradeClass(session: SessionPayload, classRoomId: string): Promise<NextResponse | null> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return null
  if (kind === "TEACHER") {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
    const classIds = await getTeacherClassRoomIds(employee.id)
    if (!classIds.includes(classRoomId)) {
      return fail("FORBIDDEN", "You can only grade assignments in your own classes", 403)
    }
    return null
  }
  return fail("FORBIDDEN", "Insufficient permissions", 403)
}

const patchSchema = z.object({
  score: z.number().min(0).optional(),
  feedback: z.string().trim().max(1000).optional(),
})

/**
 * PATCH /api/v1/assignments/[id]/submissions/[studentId] — grade / leave
 * feedback, then notify the student and every linked guardian.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; studentId: string }> }) {
  return handle(async () => {
    const access = await graderAccess(req)
    if (!access.ok) return access.response
    const g = access.session
    const { id, studentId } = await ctx.params

    const assignment = await db.assignment.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)

    const denied = await assertCanGradeClass(g, assignment.classRoomId)
    if (denied) return denied

    const student = await db.student.findUnique({ where: { id: studentId }, select: { id: true, userId: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    // Mirror the grades route roster check: only ACTIVE enrollees of the
    // assignment's class may be graded (also gates the notification fan-out).
    const enrollment = await db.enrollment.findFirst({
      where: { classRoomId: assignment.classRoomId, studentId, status: "ACTIVE" },
      select: { id: true },
    })
    if (!enrollment) {
      return fail("VALIDATION_ERROR", "Student is not enrolled in this class", 422, { studentIds: [studentId] })
    }

    const body = patchSchema.parse(await req.json())
    if (body.score !== undefined && body.score > assignment.maxScore) {
      return fail("VALIDATION_ERROR", `score cannot exceed ${assignment.maxScore}`, 422, { studentIds: [studentId] })
    }

    // A roster student without a submission row (never submitted) can still be
    // graded — the row is created on the fly.
    const unique = { assignmentId_studentId: { assignmentId: assignment.id, studentId } }
    const existing = await db.submission.findUnique({ where: unique })
    const submission = existing
      ? await db.submission.update({
          where: { id: existing.id },
          data: {
            score: body.score ?? undefined,
            feedback: body.feedback ?? undefined,
            ...(body.score !== undefined ? { status: "GRADED" } : {}),
          },
        })
      : await db.submission.create({
          data: {
            assignmentId: assignment.id,
            studentId,
            score: body.score ?? null,
            feedback: body.feedback ?? null,
            status: body.score !== undefined ? "GRADED" : "SUBMITTED",
          },
        })

    // Bilingual notification to the student's user and each guardian user.
    const recipients = new Set<string>()
    if (student.userId) recipients.add(student.userId)
    const links = await db.studentGuardian.findMany({
      // S2: homework feedback about this child never reaches a blocked guardian.
      where: { studentId, accessBlocked: false },
      include: { guardian: { select: { userId: true } } },
    })
    for (const link of links) {
      if (link.guardian.userId) recipients.add(link.guardian.userId)
    }

    if (recipients.size > 0) {
      const displayTitle = assignment.titleAr || assignment.title
      const scoreText = body.score !== undefined ? `${body.score}/${assignment.maxScore}` : null
      await db.notification.createMany({
        data: [...recipients].map((userId) => ({
          userId,
          title: `Assignment graded: ${assignment.title}`,
          titleAr: `تم تصحيح الواجب: ${displayTitle}`,
          body:
            scoreText !== null
              ? `Your assignment "${assignment.title}" was graded: ${scoreText}`
              : `Your assignment "${assignment.title}" received new feedback`,
          bodyAr:
            scoreText !== null
              ? `تم تصحيح الواجب "${displayTitle}": ${scoreText}`
              : `تمت إضافة ملاحظات على الواجب "${displayTitle}"`,
          type: "INFO",
          link: "/portal",
        })),
      })
    }

    await logAudit({
      userId: g.sub,
      action: "UPDATE",
      entity: "Submission",
      entityId: submission.id,
      meta: { assignmentId: assignment.id, studentId, score: body.score ?? null },
      ip: getClientIp(req),
    })

    return ok({ id: submission.id })
  })
}
