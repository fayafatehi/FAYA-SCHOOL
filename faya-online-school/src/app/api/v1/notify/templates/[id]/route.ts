import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  channel: z.enum(["ANY", "EMAIL", "SMS", "WHATSAPP", "PUSH"]).optional(),
  subjectEn: z.string().trim().max(200).nullable().optional(),
  subjectAr: z.string().trim().max(200).nullable().optional(),
  bodyEn: z.string().trim().min(3).max(4000).optional(),
  bodyAr: z.string().trim().min(3).max(4000).optional(),
  variables: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
})

/**
 * System templates are seeded reference content: only their wording (subject /
 * body) and the declared variables may be adjusted. Identity fields (name,
 * channel) and deletion are locked — enforced by the check in PATCH/DELETE.
 */
const SYSTEM_EDITABLE = new Set(["subjectEn", "subjectAr", "bodyEn", "bodyAr", "variables"])

/** PATCH /api/v1/notify/templates/[id] — update a template (notify:send). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const template = await db.messageTemplate.findUnique({ where: { id } })
    if (!template) return fail("NOT_FOUND", "Template not found", 404)

    const body = patchSchema.parse(await req.json())
    if (template.isSystem) {
      const locked = Object.keys(body).filter((k) => !SYSTEM_EDITABLE.has(k))
      if (locked.length > 0) {
        return fail("VALIDATION_ERROR", `System templates allow editing subject, body and variables only (locked: ${locked.join(", ")})`, 422)
      }
    }

    const updated = await db.messageTemplate.update({
      where: { id },
      data: {
        name: body.name,
        channel: body.channel,
        subjectEn: body.subjectEn !== undefined ? body.subjectEn || null : undefined,
        subjectAr: body.subjectAr !== undefined ? body.subjectAr || null : undefined,
        bodyEn: body.bodyEn,
        bodyAr: body.bodyAr,
        variables: body.variables !== undefined ? JSON.stringify(body.variables) : undefined,
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "MessageTemplate",
      entityId: id,
      meta: { code: updated.code, fields: Object.keys(body), isSystem: template.isSystem },
      ip: getClientIp(req),
    })

    return ok({ id: updated.id })
  })
}

/** DELETE /api/v1/notify/templates/[id] — system templates cannot be deleted (notify:send). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response
    const { id } = await ctx.params

    const template = await db.messageTemplate.findUnique({ where: { id } })
    if (!template) return fail("NOT_FOUND", "Template not found", 404)
    if (template.isSystem) return fail("VALIDATION_ERROR", "System templates cannot be deleted", 422)

    await db.messageTemplate.delete({ where: { id } })

    await logAudit({
      userId: g.session.sub,
      action: "DELETE",
      entity: "MessageTemplate",
      entityId: id,
      meta: { code: template.code },
      ip: getClientIp(req),
    })

    return ok({ id })
  })
}
