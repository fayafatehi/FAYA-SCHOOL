// M2: the school's wallet list — the screen beside the bank details on the
// online payments page. Stored in the Setting row "finance.wallets" as JSON
// with a stable id per wallet; ships EMPTY (no brand names in the code).
// GET needs finance:read (the list is not a secret: families see wallet names
// and the school's number on the pay page), PUT needs finance:manage.
import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import { WALLETS_SETTING_KEY, parseWallets } from "@/lib/wallets"

const walletSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).optional().or(z.literal("")),
  number: z.string().trim().min(1).max(60),
  active: z.boolean().default(true),
})

const putSchema = z.object({ wallets: z.array(walletSchema).max(20) })

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response
    const setting = await db.setting.findUnique({ where: { key: WALLETS_SETTING_KEY } })
    return ok(parseWallets(setting?.value))
  })
}

/** PUT replaces the whole list; ids keep their wallets stable across edits. */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = putSchema.parse(await req.json())
    const wallets = body.wallets.map((w) => ({
      id: w.id,
      name: w.name,
      nameAr: w.nameAr || w.name,
      number: w.number,
      active: w.active,
    }))

    // Ids must stay unique — two wallets with one id would make a payment by
    // "that wallet" ambiguous.
    const ids = new Set(wallets.map((w) => w.id))
    if (ids.size !== wallets.length) {
      return fail("VALIDATION_ERROR", "Two wallets carry the same id", 422)
    }

    const value = JSON.stringify(wallets)
    await db.setting.upsert({
      where: { key: WALLETS_SETTING_KEY },
      create: { key: WALLETS_SETTING_KEY, value },
      update: { value },
    })

    // No names, reasons or numbers in the log — only the count.
    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Setting",
      entityId: WALLETS_SETTING_KEY,
      meta: { wallets: wallets.length, active: wallets.filter((w) => w.active).length },
      ip: getClientIp(req),
    })

    return ok(wallets)
  })
}
