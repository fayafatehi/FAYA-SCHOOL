import { mkdir, writeFile } from "fs/promises"
import path from "path"

import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { portfolioRights } from "@/lib/portfolio-access"
import { dateString } from "@/lib/validation"

const KINDS = ["PROJECT", "ARTWORK", "COMPETITION", "CERTIFICATE", "READING", "OTHER"] as const

// Same types and size limit as homework submissions.
const MAX_SIZE = 10 * 1024 * 1024 // 10 MB
const ALLOWED_EXTS = ["pdf", "png", "jpg", "jpeg", "webp", "doc", "docx", "txt"]
const UPLOAD_ROOT = path.join(process.cwd(), ".data", "uploads")

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/v1/students/[id]/portfolio — the digital portfolio. Access follows
 * src/lib/portfolio-access.ts; the stored file path is NEVER sent to the
 * screen — only the original file name and whether a file exists. */
export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canRead) return fail("FORBIDDEN", "Not your portfolio", 403)

    const items = await db.portfolioItem.findMany({
      where: { studentId: id },
      orderBy: { date: "desc" },
      select: {
        id: true, kind: true, title: true, titleAr: true, description: true, descriptionAr: true,
        fileUrl: true, fileName: true, date: true, createdAt: true, createdById: true,
        createdBy: { select: { fullName: true, fullNameAr: true } },
        comments: { orderBy: { createdAt: "asc" }, select: { id: true, body: true, createdAt: true, authorId: true, author: { select: { fullName: true, fullNameAr: true } } } },
      },
    })
    return ok({
      items: items.map((i) => ({
        id: i.id,
        kind: i.kind,
        title: i.title,
        titleAr: i.titleAr,
        description: i.description,
        descriptionAr: i.descriptionAr,
        fileName: i.fileName,
        hasFile: i.fileUrl !== null,
        canModify: rights.canModifyItem(i.createdById),
        date: i.date,
        createdByName: i.createdBy.fullName,
        createdByNameAr: i.createdBy.fullNameAr,
        comments: i.comments.map((c) => ({
          id: c.id,
          body: c.body,
          createdAt: c.createdAt,
          authorName: c.author.fullName,
          authorNameAr: c.author.fullNameAr,
        })),
      })),
    })
  })
}

/** POST /api/v1/students/[id]/portfolio — add a portfolio item, optionally with
 * a file (multipart, same types and 10 MB limit as homework). Students add
 * their own work with a title and a note; teachers of the current class add
 * for their students. The stored name is made by the server. */
export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const student = await db.student.findUnique({ where: { id }, select: { id: true } })
    if (!student) return fail("NOT_FOUND", "Student not found", 404)

    const rights = await portfolioRights(g.session, id)
    if (!rights.allowed || !rights.canAdd) return fail("FORBIDDEN", "You cannot add to this portfolio", 403)

    const form = await req.formData()
    const kindRaw = String(form.get("kind") ?? "OTHER")
    const fields = z
      .object({
        kind: z.enum(KINDS).default("OTHER"),
        title: z.string().trim().min(1).max(120),
        titleAr: z.string().trim().max(120).optional(),
        description: z.string().trim().max(2000).optional(),
        descriptionAr: z.string().trim().max(2000).optional(),
        // D4 — only dates that exist: 2026-13-45 answers 422 and 31 February
        // is no longer silently saved as 3 March.
        date: dateString,
      })
      .safeParse({
        kind: kindRaw,
        title: String(form.get("title") ?? ""),
        titleAr: (form.get("titleAr") as string | null)?.trim() || undefined,
        description: (form.get("description") as string | null)?.trim() || undefined,
        descriptionAr: (form.get("descriptionAr") as string | null)?.trim() || undefined,
        date: String(form.get("date") ?? ""),
      })
    if (!fields.success) return fail("VALIDATION_ERROR", "A title and a YYYY-MM-DD date are required", 422)
    const body = fields.data

    // The optional file: same rules as homework, a SERVER-made name.
    let fileUrl: string | null = null
    let fileName: string | null = null
    const file = form.get("file")
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_SIZE) return fail("VALIDATION_ERROR", "File exceeds the 10 MB limit", 422)
      const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase().slice(0, 8) : ""
      if (!ALLOWED_EXTS.includes(ext)) {
        return fail("VALIDATION_ERROR", `Unsupported file type. Allowed: ${ALLOWED_EXTS.join(", ")}`, 422)
      }
      await mkdir(UPLOAD_ROOT, { recursive: true })
      const stored = `pf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      await writeFile(path.join(UPLOAD_ROOT, stored), Buffer.from(await file.arrayBuffer()))
      fileUrl = path.join(UPLOAD_ROOT, stored)
      fileName = file.name.slice(0, 200)
    }

    const item = await db.portfolioItem.create({
      data: {
        studentId: id,
        kind: body.kind,
        title: body.title,
        titleAr: body.titleAr || null,
        description: body.description || null,
        descriptionAr: body.descriptionAr || null,
        fileUrl,
        fileName,
        date: new Date(`${body.date}T00:00:00.000Z`),
        createdById: g.session.sub,
      },
      select: { id: true, kind: true, title: true, date: true },
    })

    await logAudit({ userId: g.session.sub, action: "CREATE", entity: "PortfolioItem", entityId: item.id, meta: { studentId: id, kind: body.kind, withFile: fileUrl !== null }, ip: getClientIp(req) })
    return ok(item, 201)
  })
}
