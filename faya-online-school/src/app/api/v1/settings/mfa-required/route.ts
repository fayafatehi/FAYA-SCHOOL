// U1 point 6: the school can require two-step sign-in for staff roles. The
// setting starts empty. Only somebody who has two-step sign-in THEMSELVES may
// change it (and settings:manage). STUDENT and PARENT are never in the list.
// Required means it cannot be switched off.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { MFA_REQUIRED_SETTING_KEY, MFA_REQUIRED_CHOICES, mfaRequiredRoles } from "@/lib/auth/mfa-gate"

const schema = z.object({ roleKeys: z.array(z.enum(MFA_REQUIRED_CHOICES)).max(20) })

export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:manage")
    if (isGuardFailure(g)) return g.response

    // The gate is for OTHERS; the school's own rule for changing the rule:
    // the person changing it has two-step sign-in themselves.
    const actor = await db.user.findUnique({ where: { id: g.session.sub }, select: { mfaEnabled: true } })
    if (!actor?.mfaEnabled) {
      return fail("MFA_SETUP_REQUIRED", "Set up two-step sign-in yourself before making it required", 403)
    }

    const { roleKeys } = schema.parse(await req.json())

    const value = JSON.stringify(roleKeys)
    await db.setting.upsert({
      where: { key: MFA_REQUIRED_SETTING_KEY },
      update: { value },
      create: { key: MFA_REQUIRED_SETTING_KEY, value },
    })

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Setting",
      entityId: MFA_REQUIRED_SETTING_KEY,
      meta: { mfaRequiredRoles: roleKeys },
      ip: getClientIp(req),
    })

    return ok({ mfaRequiredRoles: await mfaRequiredRoles(db) })
  })
}

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "settings:read")
    if (isGuardFailure(g)) return g.response
    return ok({ mfaRequiredRoles: await mfaRequiredRoles(db), choices: MFA_REQUIRED_CHOICES })
  })
}
