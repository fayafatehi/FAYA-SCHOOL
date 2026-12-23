// Online payment provider configuration (P8-06). Stored in the Setting row
// "finance.gateway" as JSON:
//   { provider, bankName?, accountNo?, iban?, instructions?, gatewayUrl?, apiKey? }
// The apiKey is write-only: GET responses mask it, PUT keeps the stored value
// when the client sends the mask or an empty string.

import { z } from "zod"

import { db } from "@/lib/prisma"
import { guard, isGuardFailure, ok, fail, handle } from "@/lib/api"
import { logAudit, getClientIp } from "@/lib/audit"

const SETTINGS_KEY = "finance.gateway"
const MASK = "••••••••"

interface GatewayConfig {
  provider: "MANUAL" | "HTTP"
  bankName?: string
  accountNo?: string
  iban?: string
  instructions?: string
  gatewayUrl?: string
  apiKey?: string
}

const DEFAULT_CONFIG: GatewayConfig = { provider: "MANUAL" }

async function getGatewayConfig(): Promise<GatewayConfig> {
  const setting = await db.setting.findUnique({ where: { key: SETTINGS_KEY } })
  if (!setting) return { ...DEFAULT_CONFIG }
  try {
    const parsed = JSON.parse(setting.value) as Partial<GatewayConfig>
    return { ...DEFAULT_CONFIG, ...parsed, provider: parsed.provider === "HTTP" ? "HTTP" : "MANUAL" }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

const putSchema = z.object({
  provider: z.enum(["MANUAL", "HTTP"]),
  bankName: z.string().trim().max(120).optional(),
  accountNo: z.string().trim().max(60).optional(),
  iban: z.string().trim().max(60).optional(),
  instructions: z.string().trim().max(1000).optional(),
  gatewayUrl: z
    .string()
    .trim()
    .url("gatewayUrl must be a valid URL")
    .refine((v) => v.startsWith("https://"), "Gateway URL must use https")
    .optional()
    .or(z.literal("")),
  apiKey: z.string().trim().max(200).optional(),
})

/** GET /api/v1/online-payments/gateway — masked provider config (finance:read). */
export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:read")
    if (isGuardFailure(g)) return g.response

    const config = await getGatewayConfig()
    const masked: GatewayConfig = { ...config }
    if (masked.apiKey) masked.apiKey = MASK
    return ok(masked)
  })
}

/** PUT /api/v1/online-payments/gateway — save provider config (finance:manage). */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard(req, "finance:manage")
    if (isGuardFailure(g)) return g.response

    const body = putSchema.parse(await req.json())
    const current = await getGatewayConfig()

    const next: GatewayConfig = {
      provider: body.provider,
      bankName: body.bankName || undefined,
      accountNo: body.accountNo || undefined,
      iban: body.iban || undefined,
      instructions: body.instructions || undefined,
      gatewayUrl: body.gatewayUrl || undefined,
      apiKey: current.apiKey,
    }
    // Masked or empty apiKey keeps the previously stored secret.
    if (body.apiKey && body.apiKey !== MASK) next.apiKey = body.apiKey
    if (next.provider !== "HTTP") {
      delete next.gatewayUrl
      delete next.apiKey
    }

    const value = JSON.stringify(next)
    await db.setting.upsert({
      where: { key: SETTINGS_KEY },
      create: { key: SETTINGS_KEY, value },
      update: { value },
    })

    // Never log the apiKey (or any secret material).
    await logAudit({
      userId: g.session.sub,
      action: "UPDATE",
      entity: "Setting",
      entityId: SETTINGS_KEY,
      meta: { provider: next.provider, hasApiKey: !!next.apiKey },
      ip: getClientIp(req),
    })

    const masked: GatewayConfig = { ...next }
    if (masked.apiKey) masked.apiKey = MASK
    return ok(masked)
  })
}
