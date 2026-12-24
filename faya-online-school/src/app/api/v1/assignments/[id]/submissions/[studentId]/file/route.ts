// Fix task 4: teachers (and admin-family roles) can open the file a student
// attached to their homework submission, through a protected download. The
// file lives in .data/uploads (written by the submission POST route); only
// submission-written file names may be opened, only for assignments in the
// teacher's own classes, and every open is audited.
import { readFile } from "fs/promises"
import path from "path"

import { db } from "@/lib/prisma"
import { fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { graderAccess, assertCanGradeClass } from "@/lib/grading-access"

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

// Only names the submission flow generates (sub-<ts>-<rand>.<ext>).
const SAFE_NAME = /^sub-[0-9a-z-]+\.[a-z0-9]{1,8}$/

/** GET — streams the submitted file (inline) after the full grading access check. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; studentId: string }> }) {
  return handle(async () => {
    const access = await graderAccess(req)
    if (!access.ok) return access.response
    const { id, studentId } = await ctx.params

    const assignment = await db.assignment.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)
    const denied = await assertCanGradeClass(access.session, assignment.classRoomId)
    if (denied) return denied

    const submission = await db.submission.findUnique({
      where: { assignmentId_studentId: { assignmentId: id, studentId } },
    })
    if (!submission?.fileUrl) return fail("NOT_FOUND", "No file attached to this submission", 404)

    // Defense in depth: the stored reference must point inside .data/uploads
    // at a name this route's sibling flow wrote — never a user-supplied path.
    const base = path.basename(submission.fileUrl)
    if (!SAFE_NAME.test(base) || path.resolve(submission.fileUrl) !== path.join(UPLOAD_ROOT, base)) {
      return fail("FORBIDDEN", "Invalid file reference", 403)
    }

    try {
      const buffer = await readFile(path.join(UPLOAD_ROOT, base))
      const ext = base.split(".").pop()!.toLowerCase()
      await logAudit({
        userId: access.session.sub,
        action: "READ",
        entity: "Submission",
        entityId: submission.id,
        meta: { assignmentId: id, studentId, file: base },
        ip: getClientIp(req),
      })
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
          "Content-Disposition": `inline; filename="homework-${base}"`,
          "Cache-Control": "private, no-store",
        },
      })
    } catch {
      return fail("NOT_FOUND", "File missing on disk", 404)
    }
  })
}
