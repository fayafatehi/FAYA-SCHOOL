// U3 point 4: the page shows the exact text to copy into Meta's form, and the
// school enters the approved name for each language. Without a name for that
// language the message fails with TEMPLATE_MISSING and the screen says which
// one. settings:read to see, settings:manage to save.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { WHATSAPP_TEMPLATE_KINDS, WHATSAPP_TEMPLATE_TEXT, templateNameSettingKey, type WhatsAppTemplateKind } from "@/lib/whatsapp-templates"

const putSchema = z.object({
  names: z.array(z.object({ kind: z.enum(WHATSAPP_TEMPLATE_KINDS as [WhatsAppTemplateKind, ...WhatsAppTemplateKind[]]), lang: z.enum(["en", "ar"]), name: z.string().trim().max(120) })),
})

/** GET /api/v1/settings/whatsapp-templates — the exact texts for Meta's form
 *  and the approved names the school entered. */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:read")
    if (isGuardFailure(g)) return g.response

    const keys = WHATSAPP_TEMPLATE_KINDS.flatMap((k) => ["en", "ar"].map((lang) => templateNameSettingKey(k, lang as "en" | "ar")))
    const rows = await db.setting.findMany({ where: { key: { in: keys } } })
    const byKey = new Map(rows.map((r) => [r.key, r.value]))

    const templates = WHATSAPP_TEMPLATE_KINDS.map((kind) => ({
      kind,
      en: { text: WHATSAPP_TEMPLATE_TEXT[kind].en, approvedName: byKey.get(templateNameSettingKey(kind, "en")) ?? null },
      ar: { text: WHATSAPP_TEMPLATE_TEXT[kind].ar, approvedName: byKey.get(templateNameSettingKey(kind, "ar")) ?? null },
    }))
    return ok({ templates })
  })
}

/** PUT /api/v1/settings/whatsapp-templates — the school enters the approved
 *  name per kind and language; an empty name clears it. */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:manage")
    if (isGuardFailure(g)) return g.response
    const { names } = putSchema.parse(await req.json())

    for (const n of names) {
      const key = templateNameSettingKey(n.kind, n.lang)
      if (n.name) {
        await db.setting.upsert({ where: { key }, update: { value: n.name }, create: { key, value: n.name } })
      } else {
        await db.setting.deleteMany({ where: { key } })
      }
    }

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Setting",
      entityId: "whatsapp.templates",
      meta: { kinds: names.map((n) => `${n.kind}.${n.lang}`) },
      ip: getClientIp(req),
    })
    return ok({ saved: true })
  })
}

