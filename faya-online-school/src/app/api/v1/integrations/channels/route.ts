import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"
import {
  getChannelsConfig,
  saveChannelsConfig,
  maskChannels,
  CHANNELS,
  type Channel,
  type ChannelConfig,
  type ChannelsConfig,
} from "@/lib/notify"

const channelSchema = z.object({
  provider: z.enum(["console", "http"]).default("console"),
  from: z.string().trim().max(200).optional(),
  senderId: z.string().trim().max(50).optional(),
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || v.startsWith("https://"), "Gateway URL must use https")
    .optional(),
  apiKey: z.string().trim().max(200).optional(),
})

const putSchema = z.object({
  EMAIL: channelSchema.optional(),
  SMS: channelSchema.optional(),
  WHATSAPP: channelSchema.optional(),
  PUSH: channelSchema.optional(),
})

/** GET /api/v1/integrations/channels — masked config + contact-data counts (notify:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "notify:read")
    if (isGuardFailure(g)) return g.response

    const [config, staffEmail, staffPhone, guardianEmail, guardianPhone] = await Promise.all([
      getChannelsConfig(),
      db.employee.count({ where: { email: { not: "" } } }),
      db.employee.count({ where: { phone: { not: "" } } }),
      db.guardian.count({ where: { email: { not: "" } } }),
      db.guardian.count({ where: { phone: { not: "" } } }),
    ])

    const contacts: Record<Channel, { staff: number; guardians: number } | null> = {
      EMAIL: { staff: staffEmail, guardians: guardianEmail },
      SMS: { staff: staffPhone, guardians: guardianPhone },
      WHATSAPP: { staff: staffPhone, guardians: guardianPhone },
      PUSH: null,
    }

    return ok({ channels: maskChannels(config), contacts })
  })
}

/** PUT /api/v1/integrations/channels — save provider config (integrations:manage). */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "integrations:manage")
    if (isGuardFailure(g)) return g.response

    const body = putSchema.parse(await req.json())
    const current = await getChannelsConfig()

    const next = { ...current } as ChannelsConfig
    for (const channel of CHANNELS) {
      const over = body[channel]
      if (!over) continue
      const cfg: ChannelConfig = { ...next[channel], ...over, provider: over.provider ?? current[channel].provider }
      // Empty or masked apiKey keeps the previously stored secret.
      if (!cfg.apiKey || cfg.apiKey === "••••••••") cfg.apiKey = current[channel]?.apiKey
      if (!cfg.url) delete cfg.url
      next[channel] = cfg
    }

    const saved = await saveChannelsConfig(next)

    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Setting",
      entityId: "integrations.channels",
      // Only channel names are audited — never apiKey values.
      meta: { channels: CHANNELS.filter((c) => body[c]) },
      ip: getClientIp(req),
    })

    return ok({ channels: maskChannels(saved) })
  })
}
