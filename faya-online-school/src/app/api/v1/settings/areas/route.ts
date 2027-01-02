// U4: the school's hidden areas.
//   GET — the current list, the hideable areas with their names, and what is
//   in use (children on a bus today, open book loans, payroll runs that
//   wait, online payments that wait for confirmation).
//   PUT — the new list (settings:manage, logged). Open payments and a
//   payroll run that wait STOP the hide; the rest needs a second press
//   (confirm: true). At first nothing is hidden, so no school changes by
//   the update.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  HIDDEN_AREAS_SETTING_KEY,
  HIDEABLE_AREAS,
  SMALL_START_AREAS,
  hiddenAreas,
  areaUsage,
} from "@/lib/areas"

const putSchema = z.object({
  areas: z.array(z.string()).max(20),
  // The second press: the screen warns first, the person confirms.
  confirm: z.boolean().optional(),
  // The "Small start" preset ticks library, payroll, AI helper, webhooks,
  // badges and lesson plans.
  smallStart: z.boolean().optional(),
})

/** GET /api/v1/settings/areas */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:read")
    if (isGuardFailure(g)) return g.response
    const [hidden, usage] = await Promise.all([hiddenAreas(db), areaUsage()])
    return ok({
      hidden: [...hidden],
      areas: HIDEABLE_AREAS.map((a) => ({ key: a.key, name: a.name, nameAr: a.nameAr, needsSchoolSwitch: a.needsSchoolSwitch ?? false })),
      usage,
      smallStart: SMALL_START_AREAS,
    })
  })
}

/** PUT /api/v1/settings/areas — the list of hidden areas. */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:manage")
    if (isGuardFailure(g)) return g.response
    const body = putSchema.parse(await req.json())

    const valid = [...new Set(body.areas)].filter((a) => HIDEABLE_AREAS.some((h) => h.key === a))
    const unknown = body.areas.filter((a) => !HIDEABLE_AREAS.some((h) => h.key === a))
    if (unknown.length > 0) return fail("VALIDATION_ERROR", `Not hideable areas: ${unknown.join(", ")}`, 422)

    const usage = await areaUsage()
    const blockers = valid
      .flatMap((a) => (usage[a]?.blocks ? [`${usage[a].label} (${usage[a].count})`] : []))
      .filter(Boolean)
    if (blockers.length > 0 && !body.confirm) {
      return fail("AREA_IN_USE", `Open work blocks the hide: ${blockers.join(", ")}`, 409, { blockers })
    }

    const value = JSON.stringify(valid)
    await db.setting.upsert({
      where: { key: HIDDEN_AREAS_SETTING_KEY },
      update: { value },
      create: { key: HIDDEN_AREAS_SETTING_KEY, value },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Setting",
      entityId: HIDDEN_AREAS_SETTING_KEY,
      meta: { hidden: valid, smallStart: body.smallStart === true, confirmed: body.confirm === true },
      ip: getClientIp(req),
    })

    return ok({ hidden: valid })
  })
}
