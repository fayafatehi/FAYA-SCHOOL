// C8 — one lesson plan. Only the plan's teacher and portal admins may open,
// edit or delete it.
//
// GET    /api/v1/lesson-plans/[id]
// PATCH  /api/v1/lesson-plans/[id]   — goals/steps/materials/homework/notes
// DELETE /api/v1/lesson-plans/[id]
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { hasPortalAdminRole, getTeacherEmployee } from "@/lib/portal"
import { logAudit, getClientIp } from "@/lib/audit"

type Ctx = { params: Promise<{ id: string }> }

const patchSchema = z.object({
  goals: z.string().min(1).max(20_000).optional(),
  steps: z.string().min(1).max(20_000).optional(),
  materials: z.string().max(20_000).nullable().optional(),
  homework: z.string().max(20_000).nullable().optional(),
  notes: z.string().max(20_000).nullable().optional(),
})

/** The plan, when the viewer may open it: its teacher or a portal admin. */
async function openablePlan(id: string, userId: string, roles: string[]) {
  const isAdmin = hasPortalAdminRole(roles)
  const employee = await getTeacherEmployee(userId)
  const plan = await db.lessonPlan.findUnique({
    where: { id },
    select: {
      id: true, date: true, goals: true, steps: true, materials: true, homework: true, notes: true,
      teacherId: true,
      classRoom: { select: { id: true, name: true, nameAr: true } },
      subject: { select: { id: true, name: true, nameAr: true } },
    },
  })
  if (!plan) return { plan: null, allowed: false, isAdmin, employeeId: employee?.id ?? null }
  const allowed = isAdmin || (employee !== null && plan.teacherId === employee.id)
  return { plan, allowed, isAdmin, employeeId: employee?.id ?? null }
}

export async function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }
    const { id } = await ctx.params
    const { plan, allowed } = await openablePlan(id, g.session.sub, g.session.roles)
    if (!plan) return fail("NOT_FOUND", "Lesson plan not found", 404)
    if (!allowed) return fail("FORBIDDEN", "This plan belongs to another teacher", 403)
    return ok({ plan })
  })
}

export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }
    const { id } = await ctx.params
    const body = patchSchema.parse(await req.json())
    const { plan, allowed } = await openablePlan(id, g.session.sub, g.session.roles)
    if (!plan) return fail("NOT_FOUND", "Lesson plan not found", 404)
    if (!allowed) return fail("FORBIDDEN", "This plan belongs to another teacher", 403)

    const updated = await db.lessonPlan.update({
      where: { id },
      data: {
        ...(body.goals === undefined ? {} : { goals: body.goals }),
        ...(body.steps === undefined ? {} : { steps: body.steps }),
        ...(body.materials === undefined ? {} : { materials: body.materials }),
        ...(body.homework === undefined ? {} : { homework: body.homework }),
        ...(body.notes === undefined ? {} : { notes: body.notes }),
        // The owner never changes: an admin editing another teacher's plan
        // keeps that teacher as the owner.
      },
    })
    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "LessonPlan",
      entityId: id,
      ip: getClientIp(req),
    })
    return ok({ plan: updated })
  })
}

export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard(req)
    if (isGuardFailure(g)) return g.response
    if (!g.session.roles.includes("TEACHER") && !hasPortalAdminRole(g.session.roles)) {
      return fail("FORBIDDEN", "Lesson plans belong to teachers", 403)
    }
    const { id } = await ctx.params
    const { allowed } = await openablePlan(id, g.session.sub, g.session.roles)
    const exists = await db.lessonPlan.findUnique({ where: { id }, select: { id: true } })
    if (!exists) return fail("NOT_FOUND", "Lesson plan not found", 404)
    if (!allowed) return fail("FORBIDDEN", "This plan belongs to another teacher", 403)

    await db.lessonPlan.delete({ where: { id } })
    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "LessonPlan",
      entityId: id,
      ip: getClientIp(req),
    })
    return ok({ deleted: true })
  })
}
