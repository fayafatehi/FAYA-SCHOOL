// FUT-04 batch 2: GET /api/v1/assistant/teacher-coach
//   TEACHER only — the students in the classes they teach (homeroom or
//   class-subject), evaluated with the FUT-06 signals, detailing the
//   highest-risk students with their weakest subjects and the study-coach
//   suggested first step. Other roles are 403: families have their own
//   coach cards, and risk levels stay staff-only.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { getTeacherClassRoomIds } from "@/lib/portal"
import { buildTeacherCoaching } from "@/lib/teacher-coach"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    if (!g.session.roles.includes("TEACHER")) {
      return fail("FORBIDDEN", "This coach speaks to teachers", 403)
    }
    const employee = await db.employee.findUnique({ where: { userId: g.session.sub }, select: { id: true } })
    if (!employee) return fail("FORBIDDEN", "No staff profile linked", 403)

    const classIds = await getTeacherClassRoomIds(employee.id)
    if (classIds.length === 0) {
      return ok({ generatedAt: new Date().toISOString(), evaluated: 0, students: [] })
    }

    // C7 — what may this teacher coach per class: their OWN subjects in the
    // class, or EVERY subject of a class they are the homeroom teacher of.
    const homeroomIds = (
      await db.classRoom.findMany({
        where: { homeroomTeacherId: employee.id, id: { in: classIds } },
        select: { id: true },
      })
    ).map((c) => c.id)
    const classSubjectRows = await db.classSubject.findMany({
      where: { OR: [{ teacherId: employee.id }, { classRoomId: { in: homeroomIds } }] },
      select: { classRoomId: true, subjectId: true },
    })
    const allowedSubjectIdsByClass = new Map<string, Set<string>>(
      classIds.map((id) => [id, new Set<string>()])
    )
    for (const row of classSubjectRows) {
      allowedSubjectIdsByClass.get(row.classRoomId)?.add(row.subjectId)
    }

    const students = await db.student.findMany({
      where: { status: "ACTIVE", currentClassRoomId: { in: classIds } },
      select: { id: true, studentNo: true, fullName: true, fullNameAr: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
      orderBy: { studentNo: "asc" },
    })

    return ok(await buildTeacherCoaching(students, 10, { allowedSubjectIdsByClass }))
  })
}
