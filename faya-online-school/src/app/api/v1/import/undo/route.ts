// T5: taking back an import. The preview shows what would go and what has to
// stay, by number and with the reason. The press sends that plan back, and
// everything is checked again in one transaction: 409 CHANGED with the new
// preview when something moved in between. The same permission as importing
// that kind. The reason is stored on the import, never in the log.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { IMPORT_PERMISSIONS, isImportKind } from "@/lib/import/permissions"
import { undoPreview, takeBack, ChangedBetweenError, NothingToTakeBackError } from "@/lib/import/undo"
import { staffHasPermission } from "@/lib/student-access"

const planRow = z.object({ model: z.string().min(1), recordId: z.string().min(1) })
const bodySchema = z.object({
  jobId: z.string().min(1),
  mode: z.enum(["preview", "confirm"]).default("preview"),
  reason: z.string().trim().max(500).optional(),
  expected: z.object({ go: z.array(planRow), stay: z.array(planRow) }).optional(),
})

/** POST /api/v1/import/undo — the preview, or the confirmed take-back. */
export async function POST(req: Request) {
  return handle(async () => {
    // Somebody without a login never learns which imports exist.
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const body = bodySchema.parse(await req.json())
    const job = await db.importJob.findUnique({ where: { id: body.jobId } })
    if (!Object.values(IMPORT_PERMISSIONS).some((p) => staffHasPermission(g.session.roles, p))) return fail("FORBIDDEN", "Insufficient permissions", 403)
    if (!job || !isImportKind(job.kind)) return fail("NOT_FOUND", "Import not found", 404)
    if (!staffHasPermission(g.session.roles, IMPORT_PERMISSIONS[job.kind])) return fail("FORBIDDEN", "Insufficient permissions", 403)
    if (job.status !== "DONE") return fail("CONFLICT", "This import was taken back already", 409)

    if (body.mode === "preview") return ok(await undoPreview(db, body.jobId))

    if ((body.reason ?? "").length < 3) return fail("VALIDATION_ERROR", "A take-back needs a reason", 422)
    if (!body.expected) return fail("VALIDATION_ERROR", "The preview is missing", 422)
    try {
      const result = await takeBack(db, body.jobId, body.reason!, body.expected)
      await logAudit({
        userId: g.session.sub,
        action: "IMPORT_TAKE_BACK",
        entity: "ImportJob",
        entityId: body.jobId,
        meta: { importNo: result.importNo, kind: result.kind, status: result.status, gone: result.go, stay: result.stay },
        ip: getClientIp(req),
      })
      return ok(result)
    } catch (err) {
      if (err instanceof ChangedBetweenError) {
        return fail("CHANGED", "The records changed between the preview and the press: nothing was deleted", 409, { ...err.preview })
      }
      if (err instanceof NothingToTakeBackError) return fail("NOTHING_TO_TAKE_BACK", err.message, 409)
      throw err
    }
  })
}
