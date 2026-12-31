// FUT-10 batch 2: read the handover signatures.
//
// GET /api/v1/transport/signatures
//   Role-scoped, one shape for everyone (the same pattern as /live):
//     - staff holding transport:read → the school's newest handovers
//     - PARENT → only their children's handovers
//     - STUDENT → only their own
//   The signed image comes back verbatim so the family can see exactly what
//   the guardian signed. Signature rows are never pruned; the list shows the
//   newest HANDOVERS_LISTED.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPermission } from "@/lib/rbac"
import { staffHasPermission } from "@/lib/student-access"
import { getParentChildren } from "@/lib/portal"
import { HANDOVERS_LISTED } from "@/lib/transport-signatures"

const HANDOVER_SELECT = {
  id: true,
  direction: true,
  stopName: true,
  signedByName: true,
  signatureData: true,
  capturedAt: true,
  student: { select: { fullName: true } },
  route: { select: { name: true, nameAr: true } },
  vehicle: { select: { plateNo: true } },
} as const

/** GET /api/v1/transport/signatures */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const roles = g.session.roles
    const userId = g.session.sub

    // The scoping comes from the roles and the assignments, never from ids
    // in the request. L4.7: the STAFF side is decided by the STAFF roles
    // only (staffHasPermission — the rule GET /live already has), so a
    // principal who is also a parent is STAFF here, not a family view of
    // nobody's children.
    let where: Record<string, unknown>
    let role: "STAFF" | "PARENT" | "STUDENT"
    if (staffHasPermission(roles, "transport:read")) {
      if (!hasPermission(g.session.perms, "transport:read")) {
        return fail("FORBIDDEN", "Insufficient permissions", 403)
      }
      where = {}
      role = "STAFF"
    } else if (roles.includes("STUDENT")) {
      where = { student: { userId } }
      role = "STUDENT"
    } else {
      where = { studentId: { in: (await getParentChildren(userId)).map((c) => c.studentId) } }
      role = "PARENT"
    }

    const handovers = await db.transportHandoverSignature.findMany({
      where,
      orderBy: { capturedAt: "desc" },
      take: HANDOVERS_LISTED,
      select: HANDOVER_SELECT,
    })

    return ok({
      role,
      generatedAt: new Date().toISOString(),
      handovers: handovers.map((h) => ({
        id: h.id,
        studentName: h.student.fullName,
        direction: h.direction,
        stopName: h.stopName,
        signedByName: h.signedByName,
        signatureData: h.signatureData,
        capturedAt: h.capturedAt.toISOString(),
        routeName: h.route.name,
        plateNo: h.vehicle.plateNo,
      })),
    })
  })
}
