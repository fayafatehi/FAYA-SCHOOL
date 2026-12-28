import { z } from "zod"
import { writeFile, mkdir } from "fs/promises"
import path from "path"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { canReadStudent, documentsAccess } from "@/lib/documents-access"

const ALLOWED_TYPES = ["BIRTH_CERT", "ID_CARD", "PHOTO", "PREV_REPORT", "VACCINATION", "TRANSFER_CERT", "OTHER"]
const ALLOWED_MIMES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain"]
const MAX_SIZE = 10 * 1024 * 1024 // 10 MB

/** GET — list a student's documents (students:read). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "students:read")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)
    // S4c: documents:manage, the principal and the child's own family —
    // not teachers and not other staff with students:read.
    if (!canReadStudent(await documentsAccess(g.session), id)) return fail("FORBIDDEN", "Not your child", 403)

    const docs = await db.studentDocument.findMany({
      where: { studentId: id },
      orderBy: { createdAt: "desc" },
    })

    return ok({
      items: docs.map((d) => ({
        id: d.id,
        type: d.type,
        title: d.title,
        fileMime: d.fileMime,
        fileSize: d.fileSize,
        notes: d.notes,
        verifyStatus: d.verifyStatus,
        verifiedAt: d.verifiedAt,
        createdAt: d.createdAt,
      })),
    })
  })
}

/** POST — multipart upload of a document (documents:manage). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "documents:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const form = await req.formData()
    const file = form.get("file")
    if (!(file instanceof File)) return fail("VALIDATION_ERROR", "file field is required", 422)
    if (file.size > MAX_SIZE) return fail("VALIDATION_ERROR", "File exceeds the 10 MB limit", 422)
    if (file.type && !ALLOWED_MIMES.includes(file.type)) {
      return fail("VALIDATION_ERROR", `Unsupported file type: ${file.type}`, 422)
    }

    const type = String(form.get("type") ?? "OTHER")
    if (!ALLOWED_TYPES.includes(type)) return fail("VALIDATION_ERROR", "Unknown document type", 422)
    const title = String(form.get("title") ?? "").trim()
    if (title.length < 2 || title.length > 120) return fail("VALIDATION_ERROR", "Title must be 2-120 characters", 422)
    const notes = String(form.get("notes") ?? "").trim().slice(0, 300)

    // Storage: .data/uploads on disk (S3-compatible object storage in production).
    const uploadDir = path.join(process.cwd(), ".data", "uploads")
    await mkdir(uploadDir, { recursive: true })
    const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase().slice(0, 8) : "bin"
    const safeBase = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const fileName = `${safeBase}.${ext}`
    const buffer = Buffer.from(await file.arrayBuffer())
    await writeFile(path.join(uploadDir, fileName), buffer)

    const doc = await db.studentDocument.create({
      data: {
        studentId: id,
        type,
        title,
        fileUrl: path.join(".data", "uploads", fileName),
        fileMime: file.type || "application/octet-stream",
        fileSize: file.size,
        notes: notes || null,
        uploadedById: g.session.sub,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPLOAD",
      entity: "StudentDocument",
      entityId: doc.id,
      meta: { studentId: id, type, size: file.size },
      ip: getClientIp(req),
    })

    return ok({ id: doc.id }, 201)
  })
}
