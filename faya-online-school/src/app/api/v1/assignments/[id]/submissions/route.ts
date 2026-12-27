import { writeFile, mkdir } from "fs/promises"
import path from "path"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getStudentScope, isLateSubmission } from "@/lib/portal"
import { graderAccess, assertCanGradeClass } from "@/lib/grading-access"

const MAX_SIZE = 10 * 1024 * 1024 // 10 MB
const ALLOWED_EXTS = ["pdf", "png", "jpg", "jpeg", "webp", "doc", "docx", "txt"]
const MAX_CONTENT = 5000

/** GET — full class roster merged with submissions (pending students included). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const access = await graderAccess(req)
    if (!access.ok) return access.response
    const g = access.session
    const { id } = await ctx.params

    const assignment = await db.assignment.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)

    const denied = await assertCanGradeClass(g, assignment.classRoomId)
    if (denied) return denied

    const [roster, submissions] = await Promise.all([
      db.enrollment.findMany({
        where: { classRoomId: assignment.classRoomId, status: "ACTIVE" },
        include: { student: { select: { id: true, fullName: true, fullNameAr: true, studentNo: true } } },
        orderBy: { student: { fullName: "asc" } },
      }),
      db.submission.findMany({ where: { assignmentId: assignment.id } }),
    ])
    const byStudent = new Map(submissions.map((s) => [s.studentId, s]))

    return ok({
      items: roster.map((e) => {
        const sub = byStudent.get(e.studentId)
        return {
          studentId: e.studentId,
          studentNo: e.student.studentNo,
          fullName: e.student.fullName,
          fullNameAr: e.student.fullNameAr,
          status: sub?.status ?? "PENDING",
          submittedAt: sub?.submittedAt ?? null,
          late: sub?.submittedAt ? isLateSubmission(assignment.dueDate, sub.submittedAt) : false,
          score: sub?.score ?? null,
          feedback: sub?.feedback ?? null,
          content: sub?.content ?? null,
          fileUrl: sub?.fileUrl ?? null,
        }
      }),
    })
  })
}

/** POST — a STUDENT submits (or re-submits) their own work: multipart formData. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "assignments:read")
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("STUDENT")) {
      return fail("FORBIDDEN", "Only students can submit assignments", 403)
    }
    const { id } = await ctx.params

    const assignment = await db.assignment.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)
    if (assignment.status === "CLOSED") {
      return fail("VALIDATION_ERROR", "Assignment is closed", 422)
    }
    // R7: a draft assignment is not open to anyone yet.
    if (assignment.status === "DRAFT") {
      return fail("VALIDATION_ERROR", "This assignment is not published yet", 422)
    }

    const scope = await getStudentScope(g.session.sub)
    if (!scope) return fail("FORBIDDEN", "No student profile linked", 403)
    if (assignment.classRoomId !== scope.classRoomId) {
      return fail("FORBIDDEN", "You can only submit to assignments in your own class", 403)
    }

    const form = await req.formData()
    const contentRaw = form.get("content")
    const content = typeof contentRaw === "string" ? contentRaw.trim() : null
    if (content && content.length > MAX_CONTENT) {
      return fail("VALIDATION_ERROR", `content exceeds ${MAX_CONTENT} characters`, 422)
    }

    const unique = { assignmentId_studentId: { assignmentId: assignment.id, studentId: scope.studentId } }
    const existing = await db.submission.findUnique({ where: unique })

    // M5: changing only the text must not silently drop the handed-in file.
    // The file is kept unless a new one is sent or the student removes it
    // with removeFile=1. Old files are never deleted from the disk — only
    // the submission's pointer changes.
    const removeFileRaw = form.get("removeFile")
    const wantsRemove = removeFileRaw === "1" || removeFileRaw === "true"

    // Storage: .data/uploads on disk (S3-compatible object storage in production),
    // same pattern as student documents.
    const file = form.get("file")
    let newFileUrl: string | null = null
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_SIZE) return fail("VALIDATION_ERROR", "File exceeds the 10 MB limit", 422)
      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase().slice(0, 8) : ""
      if (!ALLOWED_EXTS.includes(ext)) {
        return fail("VALIDATION_ERROR", `Unsupported file type. Allowed: ${ALLOWED_EXTS.join(", ")}`, 422)
      }
      const uploadDir = path.join(process.cwd(), ".data", "uploads")
      await mkdir(uploadDir, { recursive: true })
      const safeBase = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const fileName = `${safeBase}.${ext}`
      await writeFile(path.join(uploadDir, fileName), Buffer.from(await file.arrayBuffer()))
      newFileUrl = path.join(".data", "uploads", fileName)
    }

    const fileUrl = newFileUrl ?? (wantsRemove ? null : (existing?.fileUrl ?? null))
    // A kept file counts: empty text with a kept file is a valid submission.
    if (!content && !fileUrl) {
      return fail("VALIDATION_ERROR", "Provide text content or attach a file", 422)
    }

    const now = new Date()
    const late = isLateSubmission(assignment.dueDate, now)

    const submission = await db.submission.upsert({
      where: unique,
      create: {
        assignmentId: assignment.id,
        studentId: scope.studentId,
        content: content || null,
        fileUrl,
        submittedAt: now,
        status: "SUBMITTED",
      },
      update: {
        content: content || null,
        fileUrl,
        submittedAt: now,
        // Re-submitting a graded assignment sends it back for re-grading;
        // previous score/feedback are preserved until the teacher grades again.
        status: existing?.status === "GRADED" ? "PENDING" : "SUBMITTED",
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "Submission",
      entityId: submission.id,
      meta: { assignmentId: assignment.id, studentId: scope.studentId, late, resubmission: !!existing },
      ip: getClientIp(req),
    })

    return ok({ submittedAt: now, late })
  })
}
