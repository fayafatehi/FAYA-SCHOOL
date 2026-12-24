import { z } from "zod"

import { db } from "@/lib/prisma"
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

    let session = await db.attendanceSession.findFirst({
      where: { classRoomId: body.classRoomId, date, subjectId: null },
    })
    if (session) {
      session = await db.attendanceSession.update({
        where: { id: session.id },
        data: {
          takenById: takenBy?.id ?? undefined,
          note: body.note || null,
          status: "SUBMITTED",
        },
      })
    } else {
      session = await db.attendanceSession.create({
        data: {
          schoolId: classRoom.schoolId,
          classRoomId: body.classRoomId,
          date,
          takenById: takenBy?.id ?? null,
          note: body.note || null,
          status: "SUBMITTED",
          records: {
            create: body.records.map((r) => ({ studentId: r.studentId, status: r.status, note: r.note || null })),
          },
        },
      })
    }

    // replace records on update, but carry over QR check-in data so student
    // self check-ins (checkInAt / minutesLate) survive the roster submission.
    const prior = await db.attendanceRecord.findMany({ where: { sessionId: session.id } })
    const priorByStudent = new Map(prior.map((r) => [r.studentId, r]))
    await db.attendanceRecord.deleteMany({ where: { sessionId: session.id } })
    await db.attendanceRecord.createMany({
      data: body.records.map((r) => {
        const before = priorByStudent.get(r.studentId)
        return {
          sessionId: session.id,
          studentId: r.studentId,
          status: r.status,
          note: r.note || null,
          checkInAt: before?.checkInAt ?? null,
          minutesLate: before?.minutesLate ?? null,
        }
      }),
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "AttendanceSession",
      entityId: session.id,
      meta: { classRoomId: body.classRoomId, date: body.date, records: body.records.length },
      ip: getClientIp(req),
    })

    return ok({ id: session.id })
  })
}
