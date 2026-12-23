import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { verifyCheckinToken, minutesSince } from "@/lib/qr"
import { rateLimit } from "@/lib/rate-limit"

const checkinSchema = z.object({
  token: z.string().min(10).max(200),
})

/**
 * POST /api/v1/attendance/checkin — student self check-in by scanning the class QR.
 * Creates (or reuses) the OPEN daily session, then upserts the student's record
 * with checkInAt / status PRESENT or LATE based on the school's attendance settings.
 */
export async function POST(req: Request) {
  return handle(async () => {
    // Phase 9 remediation: throttle QR self check-in attempts (P9-03 warning).
    const ip = getClientIp(req)
    const limiter = rateLimit(`checkin:${ip}`, 30, 60_000)
    if (!limiter.allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Try again later.", 429)
    }

    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "Only students can self check-in", 403)
    }

    const body = checkinSchema.parse(await req.json())
    const check = verifyCheckinToken(body.token, new Date())
    if (!check.valid) {
      return fail("INVALID_TOKEN", check.error === "EXPIRED" ? "This code is no longer valid" : "Invalid code", 400)
    }

    const student = await db.student.findUnique({ where: { userId: g.session.sub } })
    if (!student) return fail("FORBIDDEN", "No student profile linked", 403)
    if (check.classRoomId !== student.currentClassRoomId) {
      return fail("FORBIDDEN", "This code belongs to a different class", 403)
    }

    const dateKey = check.dateKey!
    const date = new Date(`${dateKey}T00:00:00`)

    // Attendance settings (dayStartTime / lateAfterMinutes) with sane defaults.
    const setting = await db.setting.findUnique({ where: { key: "attendance" } })
    const cfg = (() => {
      try {
        const parsed = JSON.parse(setting?.value ?? "{}") as { dayStartTime?: string; lateAfterMinutes?: number }
        return { dayStartTime: parsed.dayStartTime ?? "07:45", lateAfterMinutes: parsed.lateAfterMinutes ?? 15 }
      } catch {
        return { dayStartTime: "07:45", lateAfterMinutes: 15 }
      }
    })()

    let session = await db.attendanceSession.findFirst({
      where: { classRoomId: check.classRoomId, date, subjectId: null },
    })
    if (!session) {
      session = await db.attendanceSession.create({
        data: {
          schoolId: student.schoolId,
          classRoomId: check.classRoomId,
          date,
          status: "OPEN",
        },
      })
    }
    if (session.status === "LOCKED") {
      return fail("SESSION_LOCKED", "Attendance for today is locked", 409)
    }

    const now = new Date()
    const mins = minutesSince(cfg.dayStartTime, now) ?? 0
    const isLate = mins > cfg.lateAfterMinutes
    const status = isLate ? "LATE" : "PRESENT"
    const minutesLate = isLate ? mins : null

    await db.attendanceRecord.upsert({
      where: { sessionId_studentId: { sessionId: session.id, studentId: student.id } },
      create: {
        sessionId: session.id,
        studentId: student.id,
        status,
        checkInAt: now,
        minutesLate,
        approvalStatus: "NOT_REQUIRED",
      },
      update: {
        status,
        checkInAt: now,
        minutesLate,
        approvalStatus: "NOT_REQUIRED",
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "QR_CHECKIN",
      entity: "AttendanceRecord",
      entityId: session.id,
      meta: { studentId: student.id, status, minutesLate },
      ip: getClientIp(req),
    })

    return ok({
      status,
      checkInAt: now.toISOString(),
      minutesLate,
      checkedIn: true,
    })
  })
}
