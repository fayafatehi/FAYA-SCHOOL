// K2: the school's list — who has not answered, by class. Staff with
// students:read (staff roles only) get the JSON list; the CSV export lives
// in consents/export under students:export, like every other export.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { CONSENT_KINDS, effectiveChildConsent, consentsScope } from "@/lib/consents"

/** GET /api/v1/consents/list?classRoomId=… */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const scope = await consentsScope({ sub: g.session.sub, roles: g.session.roles })
    if (scope.scope === "REFUSED") {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }

    const url = new URL(req.url)
    const classRoomId = url.searchParams.get("classRoomId") ?? undefined

    const students = await db.student.findMany({
      where: {
        status: "ACTIVE",
        ...(classRoomId ? { currentClassRoomId: classRoomId } : {}),
        // L1.5: a teacher sees their own pupils only; a parent sees their
        // unblocked children only.
        ...(scope.studentIds !== "all" && Array.isArray(scope.studentIds) ? { id: { in: scope.studentIds } } : {}),
      },
      orderBy: [{ currentClassRoomId: "asc" }, { fullName: "asc" }],
      select: { id: true, fullName: true, currentClass: { select: { id: true, name: true, nameAr: true } } },
    })

    const childKinds = CONSENT_KINDS.filter((k) => k.subject === "CHILD")
    const rows = []
    for (const s of students.slice(0, 1000)) {
      const kinds = []
      for (const kind of childKinds) {
        const state = await effectiveChildConsent(s.id, kind.key)
        kinds.push({ kind: kind.key, value: state.value, decided: state.decided })
      }
      rows.push({
        studentId: s.id,
        studentName: s.fullName,
        className: s.currentClass?.name ?? null,
        kinds,
      })
    }

    return ok({ classes: rows })
  })
}
