// K5: remove a school-added pickup person from a child's list. Guardians
// (who are on the list by default) are managed through the guardian links,
// not here. Nothing is anonymized away silently — the removal is audited.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { staffHasPermission } from "@/lib/student-access"

/** DELETE /api/v1/transport/pickup-people/[id] */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!staffHasPermission(g.session.roles, "guardians:manage")) {
      return fail("FORBIDDEN", "Insufficient permissions", 403)
    }
    const { id } = await ctx.params

    const person = await db.transportPickupPerson.findUnique({ where: { id }, select: { id: true, studentId: true, name: true } })
    if (!person) return fail("NOT_FOUND", "Person not found", 404)

    await db.transportPickupPerson.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "TransportPickupPerson",
      entityId: id,
      meta: { studentId: person.studentId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
