// K2: the consent texts. GET returns every kind with its current text and
// version (settings:read). PUT saves a NEW version of a kind's text when it
// changed (settings:manage) — the answers made for the old version count as
// not answered from then on, and the family is asked again.
import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { CONSENT_KINDS, consentKind, consentTextFor } from "@/lib/consents"
import { z } from "zod"

/** GET /api/v1/consents/texts */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:read")
    if (isGuardFailure(g)) return g.response

    const school = await db.school.findFirst({ select: { id: true } })
    const kinds = []
    for (const kind of CONSENT_KINDS) {
      const text = await consentTextFor(school?.id ?? "", kind.key)
      kinds.push({ key: kind.key, subject: kind.subject, titleEn: kind.titleEn, titleAr: kind.titleAr, version: text.version, textEn: text.textEn, textAr: text.textAr })
    }
    return ok({ kinds })
  })
}

const putSchema = z.object({
  kind: z.string().min(1).max(40),
  textEn: z.string().trim().min(10).max(2000),
  textAr: z.string().trim().min(10).max(2000),
})

/** PUT /api/v1/consents/texts */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:manage")
    if (isGuardFailure(g)) return g.response

    const parsed = putSchema.safeParse(await req.json())
    if (!parsed.success) {
      return fail("VALIDATION_ERROR", "Invalid request data", 422, parsed.error.issues)
    }
    const body = parsed.data
    if (!consentKind(body.kind)) return fail("VALIDATION_ERROR", "Unknown consent kind", 422)

    const school = await db.school.findFirst({ select: { id: true } })
    if (!school) return fail("INTERNAL", "School not configured", 500)

    const current = await consentTextFor(school.id, body.kind)
    if (current.textEn === body.textEn && current.textAr === body.textAr) {
      return ok({ version: current.version, changed: false })
    }

    const created = await db.consentText.create({
      data: { schoolId: school.id, kind: body.kind, version: current.version + 1, textEn: body.textEn, textAr: body.textAr },
      select: { id: true, version: true },
    })

    await logAudit({
      userId: g.session.sub,
      action: "CREATE",
      entity: "ConsentText",
      entityId: created.id,
      meta: { kind: body.kind, version: created.version },
      ip: getClientIp(req),
    })

    return ok({ version: created.version, changed: true }, 201)
  })
}
