import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { studentAccess, studentIdFilter } from "@/lib/student-access"

/**
 * GET /api/v1/attendance/summary?month=YYYY-MM[&classRoomId=..]
 * Per-student attendance totals for the month with attendance rate.
 * rate = (present + late) / (total - excused non-counted?) — we count
 * present + late as attended; excused excluded from the denominator.
 * Families get their own children only.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:read")
    if (isGuardFailure(g)) return g.response

    const access = await studentAccess(g.session, "attendance:read")

    const url = new URL(req.url)
    const monthStr = url.searchParams.get("month") ?? new Date().toISOString().slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(monthStr)) return fail("VALIDATION_ERROR", "month must be YYYY-MM", 422)
    const classRoomId = url.searchParams.get("classRoomId") ?? ""

    const [y, m] = monthStr.split("-").map((x) => parseInt(x, 10))
    const start = new Date(y, m - 1, 1)
    const end = new Date(y, m, 1) // exclusive

    const enrollments = await db.enrollment.findMany({
      where: { status: "ACTIVE", studentId: studentIdFilter(access), ...(classRoomId ? { classRoomId } : {}), classRoom: { academicYear: { isActive: true } } },
      include: {
        student: { select: { id: true, studentNo: true, fullName: true, fullNameAr: true } },
        classRoom: { select: { id: true, name: true, nameAr: true, gradeLevel: { select: { level: true } } } },
      },
      orderBy: { student: { fullName: "asc" } },
    })

    const studentIds = enrollments.map((e) => e.student.id)
    const agg = await db.attendanceRecord.groupBy({
      by: ["studentId", "status"],
      where: { studentId: { in: studentIds }, session: { date: { gte: start, lt: end } } },
      _count: { _all: true },
    })

    const items = enrollments.map((e) => {
      const mine = agg.filter((a) => a.studentId === e.student.id)
      const count = (s: string) => mine.find((a) => a.status === s)?._count._all ?? 0
      const present = count("PRESENT")
      const late = count("LATE")
      const absent = count("ABSENT")
      const excused = count("EXCUSED")
      const total = present + late + absent + excused
      const denominator = total - excused
      const rate = denominator > 0 ? Math.round(((present + late) / denominator) * 1000) / 10 : null
      return {
        studentId: e.student.id,
        studentNo: e.student.studentNo,
        fullName: e.student.fullName,
        fullNameAr: e.student.fullNameAr,
        className: e.classRoom.name,
        classNameAr: e.classRoom.nameAr,
        gradeLevel: e.classRoom.gradeLevel.level,
        present,
        late,
        absent,
        excused,
        total,
        rate,
      }
    })

    return ok({ month: monthStr, items })
  })
}
