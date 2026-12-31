// K2: the CSV export of the consents list — same shape as every export:
// students:export, audited, BOM-friendly CSV via the shared helper.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, fail, handle } from "@/lib/api"
import { toCsv } from "@/lib/csv"
import { logAudit, getClientIp } from "@/lib/audit"
import { CONSENT_KINDS, effectiveChildConsent, consentsScope } from "@/lib/consents"

/** GET /api/v1/consents/export?classRoomId=… */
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
        ...(scope.studentIds !== "all" && Array.isArray(scope.studentIds) ? { id: { in: scope.studentIds } } : {}),
      },
      orderBy: [{ currentClassRoomId: "asc" }, { fullName: "asc" }],
      select: { id: true, fullName: true, currentClass: { select: { name: true } } },
    })

    const childKinds = CONSENT_KINDS.filter((k) => k.subject === "CHILD")
    const header = ["Student", "Class", ...childKinds.flatMap((k) => [k.key, `${k.key} (state)`])]
    const rows: string[][] = []
    for (const s of students.slice(0, 2000)) {
      const cells: string[] = [s.fullName, s.currentClass?.name ?? ""]
      for (const kind of childKinds) {
        const state = await effectiveChildConsent(s.id, kind.key)
        cells.push(state.value, state.decided)
      }
      rows.push(cells)
    }

    const csv = toCsv(header, rows)
    await logAudit({ userId: g.session.sub, action: "EXPORT", entity: "ConsentAnswer", meta: { count: rows.length }, ip: getClientIp(req) })

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="faya-consents-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    })
  })
}
