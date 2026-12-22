import { z } from "zod"
import type { NextResponse } from "next/server"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { isoDateTime } from "@/lib/validation"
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

/** Teachers manage only assignments they authored; admins manage any. */
async function assertCanManage(session: SessionPayload, assignment: { teacherId: string | null }): Promise<NextResponse | null> {
  const kind = viewerKind(session.roles)
  if (kind === "ADMIN") return null
  if (kind === "TEACHER") {
    const employee = await getTeacherEmployee(session.sub)
    if (!employee) return fail("FORBIDDEN", "No employee profile linked", 403)
    if (assignment.teacherId !== employee.id) {
      return fail("FORBIDDEN", "You can only manage your own assignments", 403)
    }
    return null
  }
  return fail("FORBIDDEN", "Insufficient permissions", 403)
}

const patchSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  titleAr: z.string().trim().max(150).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  dueDate: isoDateTime.nullable().optional(),
  maxScore: z.number().int().min(1).max(1000).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "CLOSED"]).optional(),
})

/** PATCH /api/v1/assignments/[id] — partial update (assignments:manage). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "assignments:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const assignment = await db.assignment.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)

    const denied = await assertCanManage(g.session, assignment)
    if (denied) return denied

    const body = patchSchema.parse(await req.json())
    const updated = await db.assignment.update({
      where: { id },
      data: {
        title: body.title ?? undefined,
        titleAr: body.titleAr !== undefined ? body.titleAr || null : undefined,
        description: body.description !== undefined ? body.description || null : undefined,
        dueDate: body.dueDate !== undefined ? (body.dueDate ? new Date(body.dueDate) : null) : undefined,
        maxScore: body.maxScore ?? undefined,
        status: body.status ?? undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Assignment",
      entityId: id,
      meta: { fields: Object.keys(body) },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/assignments/[id] — submissions cascade (assignments:manage). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "assignments:manage")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const assignment = await db.assignment.findUnique({ where: { id } })
    if (!assignment) return fail("NOT_FOUND", "Assignment not found", 404)

    const denied = await assertCanManage(g.session, assignment)
    if (denied) return denied

    await db.assignment.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "Assignment",
      entityId: id,
      meta: { title: assignment.title, classRoomId: assignment.classRoomId },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
