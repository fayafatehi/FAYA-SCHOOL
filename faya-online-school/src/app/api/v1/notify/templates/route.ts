import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const createSchema = z.object({
  code: z
    .string()
    .regex(/^[A-Z0-9_]+$/, "Code may only contain A-Z, 0-9 and underscores")
    .min(2)
    .max(40),
  name: z.string().trim().min(1).max(100),
  channel: z.enum(["ANY", "EMAIL", "SMS", "WHATSAPP", "PUSH"]).default("ANY"),
  subjectEn: z.string().trim().max(200).optional(),
  subjectAr: z.string().trim().max(200).optional(),
  bodyEn: z.string().trim().min(3).max(4000),
  bodyAr: z.string().trim().min(3).max(4000),
  variables: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
})

function parseVariables(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]")
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []
  } catch {
    return []
  }
}

/** GET /api/v1/notify/templates — bilingual message templates, ordered by code (notify:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:read")
    if (isGuardFailure(g)) return g.response

    const rows = await db.messageTemplate.findMany({ orderBy: { code: "asc" } })
    return ok({
      items: rows.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        channel: t.channel,
        subjectEn: t.subjectEn,
        subjectAr: t.subjectAr,
        bodyEn: t.bodyEn,
        bodyAr: t.bodyAr,
        variables: parseVariables(t.variables),
        isSystem: t.isSystem,
      })),
    })
  })
}

/** POST /api/v1/notify/templates — create a template; duplicate code => 409 (notify:send). */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:send")
    if (isGuardFailure(g)) return g.response

    const body = createSchema.parse(await req.json())
    const school = await db.school.findFirst()
    if (!school) return ok(null, 500)

    // Duplicate (schoolId, code) hits the @@unique constraint; handle() maps
    // the Prisma P2002 error to a 409 DUPLICATE response.
    const template = await db.messageTemplate.create({
      data: {
        schoolId: school.id,
        code: body.code,
        name: body.name,
        channel: body.channel,
        subjectEn: body.subjectEn || null,
        subjectAr: body.subjectAr || null,
        bodyEn: body.bodyEn,
        bodyAr: body.bodyAr,
        variables: JSON.stringify(body.variables ?? []),
      },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "MessageTemplate",
      entityId: template.id,
      meta: { code: template.code, channel: template.channel },
      ip: getClientIp(req),
    })

    return ok({ id: template.id }, 201)
  })
}
