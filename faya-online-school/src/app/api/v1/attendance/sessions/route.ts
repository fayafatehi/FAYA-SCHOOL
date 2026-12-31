import { z } from "zod"

import { db } from "@/lib/prisma"
import { absenceTransitions, prepareAbsenceNotices, writeAbsenceNotices, sendPendingAbsenceNotices, inFlightSends } from "@/lib/absence-notices"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { studentAccess, studentIdFilter } from "@/lib/student-access"

const saveSchema = z.object({
  classRoomId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(300).optional().or(z.literal("")),
  records: z
    .array(
      z.object({
        studentId: z.string(),
        status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]),
        note: z.string().trim().max(200).optional().or(z.literal("")),
      })
    )
    .min(1),
})

/**
 * GET /api/v1/attendance/sessions?classRoomId=..&date=YYYY-MM-DD
 * Families get their own children only, and not the note about the whole class.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:read")
    if (isGuardFailure(g)) return g.response

    const access = await studentAccess(g.session, "attendance:read")

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId")
    const dateStr = url.searchParams.get("date")
    if (!classRoomId || !dateStr) return fail("VALIDATION_ERROR", "classRoomId and date are required", 422)

    const date = new Date(`${dateStr}T00:00:00`)

    const roster = await db.enrollment.findMany({
      where: { classRoomId, status: "ACTIVE", studentId: studentIdFilter(access) },
      include: { student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } } },
      orderBy: { student: { fullName: "asc" } },
    })

    if (!access.all && roster.length === 0) return fail("FORBIDDEN", "None of your children are in this class", 403)

    const session = await db.attendanceSession.findFirst({
      where: { classRoomId, date },
      include: { records: { where: { studentId: studentIdFilter(access) } } },
    })

    return ok({
      session: session
        ? {
            id: session.id,
            status: session.status,
            note: access.all ? session.note : null,
            records: session.records.map((r) => ({
              studentId: r.studentId,
              status: r.status,
              note: r.note,
              checkInAt: r.checkInAt,
              minutesLate: r.minutesLate,
              approvalStatus: r.approvalStatus,
            })),
          }
        : null,
      roster: roster.map((e) => ({ id: e.student.id, studentNo: e.student.studentNo, fullName: e.student.fullName, fullNameAr: e.student.fullNameAr })),
    })
  })
}

/** POST /api/v1/attendance/sessions — create or update the session + records. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:mark")
    if (isGuardFailure(g)) return g.response

    const body = saveSchema.parse(await req.json())
    const date = new Date(`${body.date}T00:00:00`)

    const classRoom = await db.classRoom.findUnique({ where: { id: body.classRoomId } })
    if (!classRoom) return fail("NOT_FOUND", "Class not found", 404)

    // Teachers may only mark attendance for their own classes
    if (g.session.roles.includes("TEACHER") && !g.session.roles.includes("SCHOOL_ADMIN")) {
      const employee = await db.employee.findUnique({ where: { userId: g.session.sub } })
      if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
      const allowed = await db.classRoom.findFirst({
        where: {
          id: body.classRoomId,
          OR: [
            { homeroomTeacherId: employee.id },
            { classSubjects: { some: { teacherId: employee.id } } },
          ],
        },
      })
      if (!allowed) return fail("FORBIDDEN", "You can only mark attendance for your own classes", 403)
    }

    const takenBy = await db.employee.findUnique({ where: { userId: g.session.sub }, select: { id: true } })

    // Duplicate studentIds within one request are invalid.
    const seen = new Set<string>()
    const duplicates = new Set<string>()
    for (const r of body.records) {
      if (seen.has(r.studentId)) duplicates.add(r.studentId)
      seen.add(r.studentId)
    }
    if (duplicates.size > 0) {
      return fail("VALIDATION_ERROR", "Duplicate studentId in records", 422, { studentIds: [...duplicates] })
    }

    // Every record's studentId must belong to the class roster (ACTIVE enrollment).
    const roster = await db.enrollment.findMany({
      where: { classRoomId: body.classRoomId, status: "ACTIVE" },
      select: { studentId: true },
    })
    const enrolledIds = new Set(roster.map((e) => e.studentId))
    const notEnrolled = [...new Set(body.records.map((r) => r.studentId).filter((id) => !enrolledIds.has(id)))]
    if (notEnrolled.length > 0) {
      return fail("VALIDATION_ERROR", "Some students are not enrolled in this class", 422, { studentIds: notEnrolled })
    }

    // K4: prepare the notice rows OUTSIDE the transaction (all the expensive
    // reads — guardians, consents, switches) so the transaction itself stays
    // fast; only the insert runs inside it.
    const transitions: { studentId: string; previous: string | null; next: string }[] = []
    const beforeRecords = await db.attendanceSession.findFirst({
      where: { classRoomId: body.classRoomId, date, subjectId: null },
      include: { records: { select: { studentId: true, status: true, approvalStatus: true } } },
    })
    for (const r of body.records) {
      const old = beforeRecords?.records.find((rec) => rec.studentId === r.studentId)
      // L2.4: decide by the status that is REALLY stored — an approved
      // absence becomes EXCUSED in the transaction, so the notice must see
      // EXCUSED (and queue nothing) here, not the ABSENT that was sent.
      const storedStatus = r.status === "ABSENT" && old?.approvalStatus === "APPROVED" ? "EXCUSED" : r.status
      transitions.push({ studentId: r.studentId, previous: old?.status ?? null, next: storedStatus })
    }
    const { becameAbsent, corrected } = absenceTransitions(transitions)
    const noticeRows = await prepareAbsenceNotices({
      schoolId: classRoom.schoolId,
      dateString: body.date,
      date,
      now: new Date(),
      becameAbsent,
      corrected,
    })

    // Everything or nothing: if one record fails, the day's roll stays as it was.
    // Each record is updated in place, so what this form doesn't send (absence
    // reason, approval, check-in and check-out time, note) is kept.
    const session = await db.$transaction(async (tx) => {
      const existing = await tx.attendanceSession.findFirst({
        where: { classRoomId: body.classRoomId, date, subjectId: null },
        include: { records: { select: { id: true, studentId: true, status: true, approvalStatus: true } } },
      })
      const saved = existing
        ? await tx.attendanceSession.update({
            where: { id: existing.id },
            data: {
              takenById: takenBy?.id ?? undefined,
              note: body.note === undefined ? undefined : body.note || null,
              status: "SUBMITTED",
            },
          })
        : await tx.attendanceSession.create({
            data: {
              schoolId: classRoom.schoolId,
              classRoomId: body.classRoomId,
              date,
              takenById: takenBy?.id ?? null,
              note: body.note || null,
              status: "SUBMITTED",
            },
          })

      const before = new Map(existing?.records.map((r) => [r.studentId, r]))
      for (const r of body.records) {
        const old = before.get(r.studentId)
        if (!old) {
          await tx.attendanceRecord.create({
            data: { sessionId: saved.id, studentId: r.studentId, status: r.status, note: r.note || null },
          })
          continue
        }
        // An approved absence is an excused one, whatever a roll opened before
        // the approval still says.
        const status = r.status === "ABSENT" && old.approvalStatus === "APPROVED" ? "EXCUSED" : r.status
        await tx.attendanceRecord.update({
          where: { id: old.id },
          data: { status, note: r.note === undefined ? undefined : r.note || null },
        })
      }
      await writeAbsenceNotices(tx, noticeRows)
      return saved
    })

    // L2.5: the answer goes out FIRST — the teacher's screen never waits on
    // a message provider. The send runs after the answer and claims the
    // PENDING rows (SENDING while in hand); the screen asks the counts from
    // GET /attendance/absence-notices.
    const send = sendPendingAbsenceNotices(classRoom.schoolId, date, new Date(), body.date).catch(() => undefined)
    inFlightSends.add(send)
    void send.then(() => inFlightSends.delete(send))

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "AttendanceSession",
      entityId: session.id,
      meta: { classRoomId: body.classRoomId, date: body.date, records: body.records.length },
      ip: getClientIp(req),
    })

    return ok({ id: session.id, noticesPending: true })
  })
}
