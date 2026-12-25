import { unlink } from "fs/promises"
import path from "path"

import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { portfolioRights } from "@/lib/portfolio-access"
import { dateString } from "@/lib/validation"

const KINDS = ["PROJECT", "ARTWORK", "COMPETITION", "CERTIFICATE", "READING", "OTHER"] as const

const updateSchema = z.object({
  kind: z.enum(KINDS).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  titleAr: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  descriptionAr: z.string().trim().max(2000).nullable().optional(),
  // D4 — only dates that exist (31 February no longer becomes 3 March).
  date: dateString.optional(),
})

// Same safe-name rule as the file download route: only names THIS upload flow
// generated (pf-<ts>-<rand>.<ext>) inside .data/uploads may ever be touched.
const UPLOAD_ROOT = path.join(process.cwd(), ".data", "uploads")
const SAFE_NAME = /^pf-[0-9a-z-]+\.[a-z0-9]{1,8}$/

type Ctx = { params: Promise<{ id: string; itemId: string }> }

/** PATCH /api/v1/students/[id]/portfolio/[itemId] — edit a portfolio item.
 * Only the person who ADDED it (a student or a teacher of the current class)
 * may change it; portal admins read, comment and delete but never edit. */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params
    const body = updateSchema.parse(await req.json())

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const item = await db.portfolioItem.findUnique({ where: { id: itemId }, select: { id: true, studentId: true, createdById: true } })
    if (!item || item.studentId !== id) return fail("NOT_FOUND", "Portfolio item not found", 404)

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canModifyItem(item.createdById)) {
      return fail("FORBIDDEN", "You can only change items you added yourself", 403)
    }

    const updated = await db.portfolioItem.update({
      where: { id: itemId },
      data: {
        ...(body.kind ? { kind: body.kind } : {}),
        ...(body.title ? { title: body.title } : {}),
        ...(body.titleAr !== undefined ? { titleAr: body.titleAr || null } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.descriptionAr !== undefined ? { descriptionAr: body.descriptionAr || null } : {}),
        ...(body.date ? { date: new Date(`${body.date}T00:00:00.000Z`) } : {}),
      },
      select: { id: true, kind: true, title: true, titleAr: true, date: true },
    })
    await logAudit({ userId: g.session.sub, action: "UPDATE", entity: "PortfolioItem", entityId: itemId, meta: { studentId: id }, ip: getClientIp(req) })
    return ok(updated)
  })
}

/** DELETE /api/v1/students/[id]/portfolio/[itemId] — remove a portfolio item:
 * the person who added it, or a portal admin (who may delete any item). */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const item = await db.portfolioItem.findUnique({
      where: { id: itemId },
      select: { id: true, studentId: true, createdById: true, title: true, fileUrl: true },
    })
    if (!item || item.studentId !== id) return fail("NOT_FOUND", "Portfolio item not found", 404)

    const rights = await portfolioRights(g.session, id)
    const mayDelete = rights.allowed && (rights.canDeleteAny || rights.canModifyItem(item.createdById))
    if (!mayDelete) return fail("FORBIDDEN", "You can only delete items you added yourself", 403)

    await db.portfolioItem.delete({ where: { id: itemId } })

    // D3 — the stored file goes with the item, but ONLY when the reference
    // passes the same safe-name check the download route uses. A file that is
    // already gone (or a reference that never was a safe pf- name) never
    // blocks the delete.
    if (item.fileUrl) {
      const base = path.basename(item.fileUrl)
      if (SAFE_NAME.test(base) && path.resolve(item.fileUrl) === path.join(UPLOAD_ROOT, base)) {
        await unlink(path.join(UPLOAD_ROOT, base)).catch(() => {})
      }
    }

    await logAudit({ userId: g.session.sub, action: "DELETE", entity: "PortfolioItem", entityId: itemId, meta: { studentId: id, title: item.title }, ip: getClientIp(req) })
    return ok({ deleted: true })
  })
}
