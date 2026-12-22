import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"

/** GET /api/v1/attendance/absences — absence approval queue (attendance:approve). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "attendance:approve")
    if (isGuardFailure(g)) return g.response

    const url = new URL(req.url)
    const status = url.searchParams.get("approvalStatus") ?? "PENDING"

    const records = await db.attendanceRecord.findMany({
      where: { approvalStatus: status },
      include: {
        student: { select: { id: true, studentNo: true, fullName: true, fullNameAr: true } },
        session: {
          include: {
            classRoom: { select: { name: true, nameAr: true } },
          },
        },
      },
      orderBy: { session: { date: "desc" } },
      take: 100,
    })

    return ok({
      items: records.map((r) => ({
        id: r.id,
        student: r.student,
        date: r.session.date,
        className: r.session.classRoom.name,
        classNameAr: r.session.classRoom.nameAr,
        status: r.status,
        absenceReason: r.absenceReason,
        note: r.note,
        approvalStatus: r.approvalStatus,
      })),
    })
  })
}
