// FUT-03 batch 1: remove a registered passkey.
//
// DELETE /api/v1/auth/passkey/[id]
//   Any active session — but only the owner's credentials are removable
//   (ownership check server-side). Audit-logged.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

/** DELETE /api/v1/auth/passkey/[id] */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response

    const { id } = await params
    const row = await db.passkeyCredential.findUnique({ where: { id }, select: { id: true, userId: true, credentialId: true } })
    if (!row || row.userId !== g.session.sub) {
      return fail("NOT_FOUND", "Passkey not found", 404)
    }

    await db.passkeyCredential.delete({ where: { id } })
    await logAudit({ userId: g.session.sub, action: "PASSKEY_REMOVED", entity: "PasskeyCredential", entityId: row.credentialId, ip: getClientIp(req) })
    return ok({ removed: true })
  })
}
