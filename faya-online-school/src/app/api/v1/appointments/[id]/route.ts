// Appointment lifecycle transitions (teacher / parent / admin-family actors).
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee, allowedAppointmentTransitions, isParentBlockedForStudent } from "@/lib/portal"
import { isoDateTime } from "@/lib/validation"

const ADMIN_ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "ACADEMIC_MANAGER", "HR_MANAGER"]

const patchSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "DECLINED", "RESCHEDULED", "COMPLETED"]),
  proposedAt: isoDateTime.optional(),
  responseNote: z.string().trim().max(300).optional().or(z.literal("")),
})

/** PATCH /api/v1/appointments/[id] — advance the appointment to an allowed status. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "dashboard:read")
    if (isGuardFailure(g)) return g.response

    const body = patchSchema.parse(await req.json())
    const { id } = await ctx.params

    const appointment = await db.appointment.findUnique({
      where: { id },
      include: { teacher: { select: { id: true, userId: true } } },
    })
    if (!appointment) return fail("NOT_FOUND", "Appointment not found", 404)

    // Resolve the acting role: teacher of this appointment, its parent, or admin-family.
    let actor: "TEACHER" | "PARENT" | "ADMIN" | null = null
    if (g.session.roles.includes("TEACHER")) {
      const employee = await getTeacherEmployee(g.session.sub)
      if (employee && appointment.teacherId === employee.id) actor = "TEACHER"
    }
    if (!actor && g.session.roles.includes("PARENT") && appointment.parentId === g.session.sub) {
      // S6.2: the blocked guardian cannot answer a meeting about that child —
      // the staff member decides, the blocked guardian hears nothing.
      if (await isParentBlockedForStudent(g.session.sub, appointment.studentId)) {
        return fail("FORBIDDEN", "Not your appointment", 403)
      }
      actor = "PARENT"
    }
    if (!actor && ADMIN_ROLES.some((r) => g.session.roles.includes(r))) actor = "ADMIN"
    if (!actor) return fail("FORBIDDEN", "Not your appointment", 403)

    const allowed = allowedAppointmentTransitions(appointment.status, actor)
    if (!allowed.includes(body.status)) {
      return fail("FORBIDDEN", `Cannot move appointment from ${appointment.status} to ${body.status}`, 403)
    }

    const data: { status: string; decidedAt: Date; proposedAt?: Date; responseNote?: string } = {
      status: body.status,
      decidedAt: new Date(),
    }
    // Only the teacher (or an admin) may propose a new time.
    if (body.proposedAt && (actor === "TEACHER" || actor === "ADMIN")) {
      data.proposedAt = new Date(body.proposedAt)
    }
    if (body.responseNote) data.responseNote = body.responseNote

    const updated = await db.appointment.update({ where: { id }, data })

    // Notify the counterpart(s): parent <-> teacher; admin actions notify both.
    // S6.2: the blocked guardian receives no notice about the child.
    const parentBlocked = await isParentBlockedForStudent(appointment.parentId, appointment.studentId)
    const notifyUserIds =
      actor === "TEACHER"
        ? parentBlocked
          ? []
          : [appointment.parentId]
        : actor === "PARENT"
          ? [appointment.teacher.userId].filter((v): v is string => Boolean(v))
          : [appointment.parentId, appointment.teacher.userId].filter(
              (v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i && v !== g.session.sub && !(v === appointment.parentId && parentBlocked)
            )
    if (notifyUserIds.length > 0) {
      await db.notification.createMany({
        data: notifyUserIds.map((userId) => ({
          userId,
          title: `Meeting request ${body.status}`,
          titleAr: "تحديث حالة طلب الاجتماع",
          body: body.responseNote || `Status: ${body.status}`,
          type: "INFO",
          link: "/portal",
        })),
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Appointment",
      entityId: id,
      meta: { from: appointment.status, to: body.status, actor },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, status: updated.status, proposedAt: updated.proposedAt, decidedAt: updated.decidedAt })
  })
}
