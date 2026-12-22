import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const ALLOWED_TYPES = ["BIRTH_CERT", "ID_CARD", "PHOTO", "PREV_REPORT", "VACCINATION", "TRANSFER_CERT", "OTHER"]

const patchable = z.object({
  type: z.string().optional(),
  title: z.string().trim().min(2).max(120).optional(),
  notes: z.string().trim().max(300).optional().or(z.literal("")),
})

/** PATCH /api/v1/documents/[id] — verify / reject / edit metadata (documents:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "documents:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const body = patchable.parse(await req.json())
    const doc = await db.studentDocument.findUnique({ where: { id } })
    if (!doc) return fail("NOT_FOUND", "Document not found", 404)

    const data: Record<string, unknown> = {}
    if (body.title !== undefined) data.title = body.title
    if (body.notes !== undefined) data.notes = body.notes || null
    if (body.type !== undefined) {
      if (!ALLOWED_TYPES.includes(body.type)) return fail("VALIDATION_ERROR", "Unknown document type", 422)
      data.type = body.type
    }

    const url = new URL(req.url)
    const decision = url.searchParams.get("decision")
    if (decision === "verify" || decision === "reject") {
      data.verifyStatus = decision === "verify" ? "VERIFIED" : "REJECTED"
      data.verifiedById = g.session.sub
      data.verifiedAt = new Date()
    }

    const updated = await db.studentDocument.update({ where: { id }, data })

    await logAudit({
      userId: g.session.sub,
      action: decision === "verify" || decision === "reject" ? "VERIFY" : "UPDATE",
      entity: "StudentDocument",
      entityId: id,
      meta: { decision: decision ?? "metadata", studentId: doc.studentId },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id, verifyStatus: updated.verifyStatus })
  })
}

/** DELETE /api/v1/documents/[id] — remove document and its stored file (documents:manage). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "documents:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const doc = await db.studentDocument.findUnique({ where: { id } })
    if (!doc) return fail("NOT_FOUND", "Document not found", 404)

    const { unlink } = await import("fs/promises")
    const path = await import("path")
    const abs = path.join(process.cwd(), doc.fileUrl)
    const uploadsRoot = path.join(process.cwd(), ".data", "uploads")
    if (!path.resolve(abs).startsWith(path.resolve(uploadsRoot))) {
      return fail("FORBIDDEN", "Invalid file path", 403)
    }
    await unlink(abs).catch(() => {}) // file may already be gone; record removal is authoritative
    await db.studentDocument.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "StudentDocument",
      entityId: id,
      meta: { studentId: doc.studentId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
