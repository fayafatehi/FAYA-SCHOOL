// C8 — the teacher's class-subject pairs for the lesson-plan picker: every
// class-subject the signed-in teacher teaches (a portal admin gets the whole
// school's pairs). GET /api/v1/lesson-plans/classes
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPortalAdminRole } from "@/lib/portal"
import { db } from "@/lib/prisma"

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }

    const where = hasPortalAdminRole(g.session.roles)
      ? {}
      : { teacher: { userId: g.session.sub } }
    const rows = await db.classSubject.findMany({
      where,
      orderBy: [{ classRoom: { name: "asc" } }],
      select: {
        id: true,
        classRoom: { select: { id: true, name: true, nameAr: true } },
        subject: { select: { id: true, name: true, nameAr: true } },
      },
    })
    return ok({ classSubjects: rows })
  })
}
