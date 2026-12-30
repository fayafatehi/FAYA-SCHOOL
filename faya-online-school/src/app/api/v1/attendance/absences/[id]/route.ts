import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const decisionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().max(200).optional().or(z.literal("")),
})

/** PATCH /api/v1/attendance/absences/[id] — decide an absence request; notifies guardians. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "attendance:approve")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = decisionSchema.parse(await req.json())

    const record = await db.attendanceRecord.findUnique({
      where: { id },
      include: {
        student: { include: { guardians: { where: { accessBlocked: false }, include: { guardian: { include: { user: true } } } } } },
        session: { include: { classRoom: true } },
      },
    })
    if (!record) return fail("NOT_FOUND", "Attendance record not found", 404)
    if (record.approvalStatus !== "PENDING") {
      return fail("DUPLICATE", `Absence already ${record.approvalStatus.toLowerCase()}`, 409)
    }

    const approved = body.decision === "APPROVED"
    await db.attendanceRecord.update({
      where: { id },
      data: {
        approvalStatus: body.decision,
        status: approved ? "EXCUSED" : record.status,
        absenceReason: body.reason || record.absenceReason,
        approvedById: g.session.sub,
      },
    })

    // Notify parent users linked to the student.
    const recipients = record.student.guardians.filter((l) => l.guardian.user)
    if (recipients.length > 0) {
      await db.notification.createMany({
        data: recipients.map((l) => ({
          userId: l.guardian.user!.id,
          title: approved ? "Absence excuse approved" : "Absence excuse rejected",
          titleAr: approved ? "تم اعتماد إذن الغياب" : "تم رفض إذن الغياب",
          body: approved
            ? `The absence of ${record.student.fullName} on ${record.session.date.toISOString().slice(0, 10)} was approved.`
            : `The absence excuse for ${record.student.fullName} on ${record.session.date.toISOString().slice(0, 10)} was rejected.`,
          bodyAr: approved
            ? `تم اعتماد غياب الطالب ${record.student.fullNameAr ?? record.student.fullName} بتاريخ ${record.session.date.toISOString().slice(0, 10)}.`
            : `تم رفض إذن غياب الطالب ${record.student.fullNameAr ?? record.student.fullName} بتاريخ ${record.session.date.toISOString().slice(0, 10)}.`,
          type: approved ? "INFO" : "WARNING",
          link: "/portal",
        })),
      })
    }

    await logAudit({
      userId: g.session.sub,
      action: "ABSENCE_DECISION",
      entity: "AttendanceRecord",
      entityId: id,
      meta: { to: body.decision, studentId: record.studentId },
      ip: getClientIp(req),
    })

    return ok({ id, approvalStatus: body.decision })
  })
}
