// C5 — protected download for a portfolio file, the same shape as the
// homework file download: only names THIS upload flow generated (pf-*.ext)
// inside .data/uploads may be opened, only by someone who may read the
// portfolio, and every open is audited. The stored path never reaches a
// screen — this route is the only way in.
import { readFile } from "fs/promises"
import path from "path"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { portfolioRights } from "@/lib/portfolio-access"

const UPLOAD_ROOT = path.join(process.cwd(), ".data", "uploads")

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain; charset=utf-8",
}

// Only names the portfolio upload flow generates (pf-<ts>-<rand>.<ext>).
const SAFE_NAME = /^pf-[0-9a-z-]+\.[a-z0-9]{1,8}$/

/** GET — streams the portfolio file (inline) after the full access check. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; itemId: string }> }) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id, itemId } = await ctx.params

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canRead) return fail("FORBIDDEN", "Not your portfolio", 403)

    const item = await db.portfolioItem.findFirst({
      where: { id: itemId, studentId: id },
      select: { id: true, fileUrl: true, fileName: true, title: true },
    })
    if (!item) return fail("NOT_FOUND", "Portfolio item not found", 404)
    if (!item.fileUrl) return fail("NOT_FOUND", "No file attached to this item", 404)

    // Defense in depth: the stored reference must point inside .data/uploads
    // at a name this route's sibling flow wrote — never a user-supplied path.
    const base = path.basename(item.fileUrl)
    if (!SAFE_NAME.test(base) || path.resolve(item.fileUrl) !== path.join(UPLOAD_ROOT, base)) {
      return fail("FORBIDDEN", "Invalid file reference", 403)
    }

    try {
      const buffer = await readFile(path.join(UPLOAD_ROOT, base))
      const ext = base.split(".").pop()!.toLowerCase()
      await logAudit({
        userId: g.session.sub,
        action: "READ",
        entity: "PortfolioItem",
        entityId: item.id,
        meta: { studentId: id, file: base },
        ip: getClientIp(req),
      })
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
          "Content-Disposition": `inline; filename="portfolio-${base}"`,
          "Cache-Control": "private, no-store",
        },
      })
    } catch {
      return fail("NOT_FOUND", "File missing on disk", 404)
    }
  })
}
