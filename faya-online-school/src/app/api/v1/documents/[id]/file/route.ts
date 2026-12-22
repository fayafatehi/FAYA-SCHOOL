import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit } from "@/lib/audit"

/** GET /api/v1/documents/[id]/file — streams the stored file to permitted viewers. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const doc = await db.studentDocument.findUnique({
      where: { id },
      include: { student: { include: { guardians: { include: { guardian: true } } } } },
    })
    if (!doc) return fail("NOT_FOUND", "Document not found", 404)

    if (g.session.roles.includes("PARENT") && !g.session.roles.includes("TEACHER")) {
      const own = doc.student.guardians.some((sg) => sg.guardian.userId === g.session.sub)
      if (!own) return fail("FORBIDDEN", "Not your child", 403)
    }

    const { readFile } = await import("fs/promises")
    const path = await import("path")
    const abs = path.join(process.cwd(), doc.fileUrl)
    // Path traversal guard: the stored path must stay inside the uploads directory.
    const uploadsRoot = path.join(process.cwd(), ".data", "uploads")
    if (!path.resolve(abs).startsWith(path.resolve(uploadsRoot))) {
      return fail("FORBIDDEN", "Invalid file path", 403)
    }

    let data: Buffer
    try {
      data = await readFile(abs)
    } catch {
      return fail("NOT_FOUND", "File missing from storage", 404)
    }

    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": doc.fileMime ?? "application/octet-stream",
        "Content-Disposition": `inline; filename="${path.basename(abs)}"`,
        "Cache-Control": "private, no-store",
      },
    })
  })
}
