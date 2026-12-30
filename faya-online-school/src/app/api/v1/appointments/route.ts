// Parent-teacher meeting appointments: role-scoped list + parent-initiated requests.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { isoDateTime } from "@/lib/validation"
import {
  PORTAL_ADMIN_ROLES,
  getTeacherEmployee,
  getTeacherClassRoomIds,
  getParentChildren,
  isChildOfParent,
} from "@/lib/portal"

// Admin-family roles see every appointment (optionally filtered by status).
const ADMIN_ROLES: readonly string[] = PORTAL_ADMIN_ROLES

const createSchema = z.object({
  teacherId: z.string().min(1),
  studentId: z.string().min(1).optional(),
  preferredAt: isoDateTime,
  reason: z.string().trim().min(1).max(500),
})

/** GET /api/v1/appointments?status= */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const status = url.searchParams.get("status") || ""

    const isAdmin = ADMIN_ROLES.some((r) => g.session.roles.includes(r))
    const scopes: Array<Record<string, unknown>> = []

    if (!isAdmin) {
      if (g.session.roles.includes("PARENT")) {
        // S6.2: a blocked guardian hears nothing about the blocked child — the
        // meetings that carry the child disappear from their list (a meeting
        // without a child carries no child data and stays).
        const visible = await getParentChildren(g.session.sub)
        scopes.push({
          parentId: g.session.sub,
          OR: [{ studentId: null }, { studentId: { in: visible.map((c) => c.studentId) } }],
        })
      }
      if (g.session.roles.includes("TEACHER")) {
        const employee = await getTeacherEmployee(g.session.sub)
        if (employee) scopes.push({ teacherId: employee.id })
      }
      if (scopes.length === 0) {
        return fail("FORBIDDEN", "You are not allowed to view appointments", 403)
      }
    }

    const rows = await db.appointment.findMany({
      where: {
        ...(isAdmin ? {} : { OR: scopes }),
        status: status || undefined,
      },
      orderBy: { preferredAt: "desc" },
      take: 200,
      include: {
        teacher: { select: { id: true, fullName: true, fullNameAr: true } },
        parent: { select: { id: true, fullName: true } },
        student: { select: { id: true, fullName: true, fullNameAr: true } },
      },
    })

    return ok({
      items: rows.map((a) => ({
        id: a.id,
        status: a.status,
        preferredAt: a.preferredAt,
        proposedAt: a.proposedAt,
        reason: a.reason,
        responseNote: a.responseNote,
        teacher: { id: a.teacher.id, fullName: a.teacher.fullName, fullNameAr: a.teacher.fullNameAr },
        parent: { id: a.parent.id, name: a.parent.fullName },
        student: a.student
          ? { id: a.student.id, fullName: a.student.fullName, fullNameAr: a.student.fullNameAr }
          : null,
        createdAt: a.createdAt,
      })),
    })
  })
}

/** POST /api/v1/appointments — PARENT only: request a meeting with a teacher. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("PARENT")) {
      return fail("FORBIDDEN", "Only parents can request meetings", 403)
    }

    const body = createSchema.parse(await req.json())

    // Contacts are keyed by user id; the dialog passes that id through.
    // Accept either the user id or the employee PK for robustness.
    let teacher = await db.employee.findUnique({
      where: { id: body.teacherId },
      include: { user: { select: { id: true } } },
    })
    if (!teacher) {
      teacher = await db.employee.findUnique({
        where: { userId: body.teacherId },
        include: { user: { select: { id: true } } },
      })
    }
    if (!teacher || !teacher.isTeacher) return fail("NOT_FOUND", "Teacher not found", 404)

    const preferredAt = new Date(body.preferredAt)
    if (preferredAt.getTime() <= Date.now()) {
      return fail("VALIDATION_ERROR", "preferredAt must be in the future", 422)
    }

    const children = await getParentChildren(g.session.sub)
    const teacherClassIds = await getTeacherClassRoomIds(teacher.id)
    const childClassIds = children.map((c) => c.classRoomId).filter((id): id is string => Boolean(id))

    let studentId: string | null = null
    if (body.studentId) {
      if (!isChildOfParent(children, body.studentId)) {
        return fail("FORBIDDEN", "Student is not your child", 403)
      }
      const child = children.find((c) => c.studentId === body.studentId)
      if (!child?.classRoomId || !teacherClassIds.includes(child.classRoomId)) {
        return fail("FORBIDDEN", "This teacher does not teach your child's class", 403)
      }
      studentId = body.studentId
    } else if (!teacherClassIds.some((id) => childClassIds.includes(id))) {
      return fail("FORBIDDEN", "This teacher does not teach your children", 403)
    }

    const appointment = await db.appointment.create({
      data: {
        schoolId: teacher.schoolId,
        teacherId: teacher.id,
        parentId: g.session.sub,
        studentId,
        preferredAt,
        reason: body.reason,
        status: "PENDING",
      },
    })

    if (teacher.userId) {
      await db.notification.create({
        data: {
          userId: teacher.userId,
          title: "New meeting request",
          titleAr: "طلب اجتماع جديد",
          body: `${g.session.name} — ${body.reason}`,
          type: "INFO",
          link: "/portal",
        },
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Appointment",
      entityId: appointment.id,
      meta: { teacherId: teacher.id, studentId, preferredAt: body.preferredAt },
      ip: getClientIp(req),
    })

    return ok({ id: appointment.id }, 201)
  })
}
