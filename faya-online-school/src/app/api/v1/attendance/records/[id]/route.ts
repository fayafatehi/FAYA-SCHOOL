import { z } from "zod"

import { db } from "@/lib/prisma"
import { absenceTransitions, prepareAbsenceNotices, writeAbsenceNotices, sendPendingAbsenceNotices, inFlightSends } from "@/lib/absence-notices"
import { toDateString } from "@/lib/utils"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]).optional(),
  checkOutAt: z.string().optional().or(z.literal("")), // "HH:mm"
  minutesLate: z.number().int().min(0).max(600).nullable().optional(),
  absenceReason: z.string().trim().max(200).optional().or(z.literal("")),
  note: z.string().trim().max(200).optional().or(z.literal("")),
})

function atTime(sessionDate: Date, hhmm: string): Date | null {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10))
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  const d = new Date(sessionDate)
  d.setHours(h, m, 0, 0)
  return d
}

/** PATCH /api/v1/attendance/records/[id] — checkout / late minutes / reason corrections. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params
    const body = patchSchema.parse(await req.json())

    const record = await db.attendanceRecord.findUnique({
      where: { id },
      include: { session: true },
    })
    if (!record) return fail("NOT_FOUND", "Record not found", 404)

    // Teachers may only edit records of sessions for their own classes.
    if (g.session.roles.includes("TEACHER") && !g.session.roles.includes("SCHOOL_ADMIN")) {
      const employee = await db.employee.findUnique({ where: { userId: g.session.sub } })
      const allowed = employee
        ? await db.classRoom.findFirst({
            where: {
              id: record.session.classRoomId,
              OR: [{ homeroomTeacherId: employee.id }, { classSubjects: { some: { teacherId: employee.id } } }],
            },
          })
        : null
      if (!allowed) return fail("FORBIDDEN", "You can only edit attendance for your own classes", 403)
    }

    const data: Record<string, unknown> = {}
    // An approved absence is an excused one, as in the save of the whole list.
    const storedStatus = body.status === "ABSENT" && record.approvalStatus === "APPROVED" ? "EXCUSED" : (body.status ?? record.status)
    if (body.status !== undefined) data.status = storedStatus
    if (body.minutesLate !== undefined) data.minutesLate = body.minutesLate
    if (body.absenceReason !== undefined) data.absenceReason = body.absenceReason || null
    if (body.note !== undefined) data.note = body.note || null
    if (body.checkOutAt !== undefined) {
      data.checkOutAt = body.checkOutAt ? atTime(record.session.date, body.checkOutAt) : null
    }

    // K4: a single-record correction flows through the same absence-message
    // rules as a full list save, decided by the status that is really stored,
    // and written together with the record.
    const school = await db.school.findFirst({ select: { id: true, timezone: true } })
    if (!school) {
      await db.attendanceRecord.update({ where: { id }, data })
    } else {
      const { becameAbsent, corrected } = absenceTransitions([{ studentId: record.studentId, previous: record.status, next: storedStatus }])
      const noticePlan = await prepareAbsenceNotices({
        schoolId: school.id,
        dateString: toDateString(record.session.date),
        date: record.session.date,
        now: new Date(),
        becameAbsent,
        corrected,
      })
      await db.$transaction(async (tx) => {
        await tx.attendanceRecord.update({ where: { id }, data })
        await writeAbsenceNotices(tx, record.sessionId, noticePlan)
      })
      // L2.5: fire without waiting — registered so tests can settle it.
      const send = sendPendingAbsenceNotices(school.id, record.session.date, new Date(), toDateString(record.session.date)).catch(() => undefined)
      inFlightSends.add(send)
      void send.then(() => inFlightSends.delete(send))
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "AttendanceRecord",
      entityId: id,
      meta: { fields: Object.keys(data), studentId: record.studentId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
