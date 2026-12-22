import { z } from "zod"
import type { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { getTeacherEmployee } from "@/lib/portal"
import type { SessionPayload } from "@/lib/auth/session"

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "ACADEMIC_MANAGER"])

type Viewer = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "OTHER"

function viewerKind(roles: string[]): Viewer {
  if (roles.some((r) => ADMIN_ROLES.has(r))) return "ADMIN"
  if (roles.includes("TEACHER")) return "TEACHER"
  if (roles.includes("STUDENT")) return "STUDENT"
  if (roles.includes("PARENT")) return "PARENT"
  return "OTHER"
}

/** Teachers manage lessons only on courses they own; admins on any. */
async function assertCanManage(session: SessionPayload, course: { teacherId: string | null }): Promise<NextResponse | null> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return null
  if (kind === "TEACHER") {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
    if (course.teacherId !== employee.id) {
      return fail("FORBIDDEN", "You can only manage lessons on your own courses", 403)
    }
    return null
  }
  return fail("FORBIDDEN", "Insufficient permissions", 403)
}

const patchSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  titleAr: z.string().trim().max(150).nullable().optional(),
  content: z.string().max(20000).nullable().optional(),
  videoUrl: z.url().max(500).nullable().optional(),
  materialUrl: z.url().max(500).nullable().optional(),
  orderIndex: z.number().int().min(0).optional(),
})

/** PATCH /api/v1/lessons/[id] — partial update (lms:manage; course owner). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "lms:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const lesson = await db.lesson.findUnique({ where: { id }, include: { course: true } })
    if (!lesson) return fail("NOT_FOUND", "Lesson not found", 404)

    const denied = await assertCanManage(g.session, lesson.course)
    if (denied) return denied

    const body = patchSchema.parse(await req.json())
    const updated = await db.lesson.update({
      where: { id },
      data: {
        title: body.title ?? undefined,
        titleAr: body.titleAr !== undefined ? body.titleAr || null : undefined,
        content: body.content !== undefined ? body.content || null : undefined,
        videoUrl: body.videoUrl !== undefined ? body.videoUrl || null : undefined,
        materialUrl: body.materialUrl !== undefined ? body.materialUrl || null : undefined,
        orderIndex: body.orderIndex ?? undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Lesson",
      entityId: id,
      meta: { courseId: updated.courseId, fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/lessons/[id] — (lms:manage; course owner). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "lms:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const lesson = await db.lesson.findUnique({ where: { id }, include: { course: true } })
    if (!lesson) return fail("NOT_FOUND", "Lesson not found", 404)

    const denied = await assertCanManage(g.session, lesson.course)
    if (denied) return denied

    await db.lesson.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Lesson",
      entityId: id,
      meta: { courseId: lesson.courseId, title: lesson.title },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
