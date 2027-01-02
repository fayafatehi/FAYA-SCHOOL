// T5: taking back an import. The preview shows what would go and what has
// to stay (by kind, with the reason); the confirmation runs in one
// Serializable transaction that checks everything again — 409 CHANGED with
// the new preview when anything moved between the two. The same permission
// as importing the job's kind. The reason is stored on the import, never in
// the log.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { undoPreview, takeBack, ChangedBetweenError } from "@/lib/import/undo"

const KIND_PERMISSIONS: Record<string, string> = {
  classes: "classes:manage",
  fees: "finance:manage",
  staff: "staff:create",
  students: "students:create",
  guardians: "guardians:manage",
}

const planRow = z.object({ model: z.string().min(1), recordId: z.string().min(1) })
const bodySchema = z.object({
  jobId: z.string().min(1),
  mode: z.enum(["preview", "confirm"]).default("preview"),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
  // What the screen's preview showed — the take-back refuses with 409
  // CHANGED when the records no longer agree with it.
  expected: z.object({ go: z.array(planRow), stay: z.array(planRow) }).optional(),
})

/** POST /api/v1/import/undo — the preview, or the confirmed take-back. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = bodySchema.parse(await req.json())

    const job = await db.importJob.findUnique({ where: { id: body.jobId } })
    if (!job) return fail("NOT_FOUND", "Import not found", 404)
    const g = await guard(req, KIND_PERMISSIONS[job.kind] ?? "")
    if (isGuardFailure(g)) return g.response

    if (job.status !== "DONE") {
      return fail("CONFLICT", `This import was already ${job.status.toLowerCase().replace(/_/g, " ")}`, 409)
    }
    if (body.mode === "confirm" && !(body.reason ?? "").trim()) {
      return fail("VALIDATION_ERROR", "A take-back needs a reason", 422)
    }

    if (body.mode === "preview") {
      const preview = await undoPreview(db, body.jobId)
      return ok(preview)
    }

    try {
      const result = await takeBack(db, body.jobId, g.session.sub, body.reason ?? "", body.expected)
      await logAudit({
        userId: g.session.sub,
        action: "IMPORT_TAKE_BACK",
        entity: "ImportJob",
        entityId: body.jobId,
        meta: { importNo: result.importNo, status: result.status, gone: result.go, stay: result.stay },
        ip: getClientIp(req),
      })
      return ok(result)
    } catch (err) {
      if (err instanceof ChangedBetweenError) {
        return fail("CHANGED", "The records changed between the preview and the confirmation — nothing was deleted", 409, {
          go: err.preview.go,
          stay: err.preview.stay,
        })
      }
      throw err
    }
  })
}
