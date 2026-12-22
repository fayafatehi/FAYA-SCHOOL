// Shared notification core: bilingual template rendering, channel adapters
// (console simulation + HTTP gateway), retry with backoff, delivery logging.
//
// Provider configuration lives in a Setting row "integrations.channels":
//   { EMAIL: { provider, from, url?, apiKey? }, SMS: { provider, senderId, url?, apiKey? }, ... }
// The "console" provider never sends anything externally — it records a
// SIMULATED delivery so the whole flow is testable in any environment.

import { db } from "@/lib/prisma"

export type Channel = "EMAIL" | "SMS" | "WHATSAPP" | "PUSH"
export const CHANNELS: Channel[] = ["EMAIL", "SMS", "WHATSAPP", "PUSH"]

export type ChannelConfig = {
  provider: string // "console" | "http"
  from?: string // email sender address
  senderId?: string // SMS/WhatsApp sender id
  url?: string // HTTP gateway endpoint
  apiKey?: string // HTTP gateway credential
}

export type ChannelsConfig = Record<Channel, ChannelConfig>

const SETTINGS_KEY = "integrations.channels"

export const DEFAULT_CHANNELS: ChannelsConfig = {
  EMAIL: { provider: "console", from: "no-reply@faya.school" },
  SMS: { provider: "console", senderId: "FAYA" },
  WHATSAPP: { provider: "console" },
  PUSH: { provider: "console" },
}

/** Read channel config from settings, merged over defaults. Unknown providers fall back to console. */
export async function getChannelsConfig(): Promise<ChannelsConfig> {
  const setting = await db.setting.findUnique({ where: { key: SETTINGS_KEY } })
  let stored: Partial<Record<Channel, Partial<ChannelConfig>>> = {}
  try {
    stored = (JSON.parse(setting?.value ?? "{}") as Partial<Record<Channel, Partial<ChannelConfig>>>) ?? {}
  } catch {
    stored = {}
  }
  const merged = {} as ChannelsConfig
  for (const channel of CHANNELS) {
    const base = DEFAULT_CHANNELS[channel]
    const over = stored[channel] ?? {}
    merged[channel] = {
      ...base,
      ...over,
      provider: over.provider || base.provider,
    }
    if (merged[channel].provider !== "console" && merged[channel].provider !== "http") {
      merged[channel].provider = "console"
    }
  }
  return merged
}

/** Mask secrets for API responses. */
export function maskChannels(config: ChannelsConfig): ChannelsConfig {
  const masked = {} as ChannelsConfig
  for (const channel of CHANNELS) {
    const c = { ...config[channel] }
    if (c.apiKey) c.apiKey = "••••••••"
    masked[channel] = c
  }
  return masked
}

/** Persist channel config. Empty apiKey values keep the previously stored one. */
export async function saveChannelsConfig(next: ChannelsConfig): Promise<ChannelsConfig> {
  const current = await getChannelsConfig()
  for (const channel of CHANNELS) {
    const cfg = next[channel]
    if (cfg && cfg.apiKey === "••••••••") {
      cfg.apiKey = current[channel]?.apiKey
    }
    if (cfg && !cfg.provider) cfg.provider = DEFAULT_CHANNELS[channel].provider
  }
  const value = JSON.stringify(next)
  await db.setting.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, value },
    update: { value },
  })
  return getChannelsConfig()
}

/** Render {{variable}} placeholders. Returns the text plus any unresolved keys. */
export function renderTemplate(text: string, vars: Record<string, string | number> = {}): { text: string; missing: string[] } {
  const missing = new Set<string>()
  const out = text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => {
    const v = vars[key]
    if (v === undefined || v === null) {
      missing.add(key)
      return ""
    }
    return String(v)
  })
  return { text: out, missing: [...missing] }
}

/** Pick EN or AR subject/body from a template row. */
export function pickTemplateLocale(
  tpl: { subjectEn?: string | null; subjectAr?: string | null; bodyEn: string; bodyAr: string },
  locale: "en" | "ar"
): { subject: string | null; body: string } {
  return locale === "ar"
    ? { subject: tpl.subjectAr ?? tpl.subjectEn ?? null, body: tpl.bodyAr }
    : { subject: tpl.subjectEn ?? tpl.subjectAr ?? null, body: tpl.bodyEn }
}

export type SendOutcome = {
  status: "SENT" | "SIMULATED" | "FAILED"
  provider: string
  error?: string
  attempts: number
}

type Attempt = { ok: boolean; retryable?: boolean; error?: string }

/** Retry with exponential backoff; only re-attempts when the attempt is marked retryable. */
export async function withRetry<T extends Attempt>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 150): Promise<{ result: T; attempts: number }> {
  let last: T
  let tried = 0
  for (let i = 0; i < attempts; i++) {
    tried = i + 1
    last = await fn()
    if (last.ok) return { result: last, attempts: tried }
    if (!last.retryable || i === attempts - 1) break
    await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, i)))
  }
  return { result: last!, attempts: tried }
}

/** POST the message to a configured HTTP gateway (generic JSON contract). */
async function dispatchHttp(cfg: ChannelConfig, payload: Record<string, unknown>): Promise<Attempt> {
  if (!cfg.url) return { ok: false, retryable: false, error: "Gateway URL not configured" }
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    })
    if (res.status >= 500) return { ok: false, retryable: true, error: `Gateway ${res.status}` }
    if (res.status >= 400) return { ok: false, retryable: false, error: `Gateway rejected: ${res.status}` }
    return { ok: true }
  } catch (e) {
    return { ok: false, retryable: true, error: e instanceof Error ? e.message : "Gateway unreachable" }
  }
}

export type ChannelSend = {
  schoolId: string
  channel: Channel
  recipient?: string | null
  subject?: string | null
  body: string
  templateCode?: string | null
  userId?: string | null
  vars?: Record<string, unknown>
}

/**
 * Send one message through its channel and record the delivery.
 * Console provider => SIMULATED (no external call). HTTP provider => retried with backoff.
 */
export async function sendChannelMessage(send: ChannelSend): Promise<SendOutcome & { deliveryId: string }> {
  const config = await getChannelsConfig()
  const cfg = config[send.channel]
  let outcome: SendOutcome

  if (cfg.provider === "http") {
    const { result, attempts } = await withRetry(() =>
      dispatchHttp(cfg, {
        channel: send.channel,
        to: send.recipient,
        from: cfg.from ?? cfg.senderId,
        subject: send.subject,
        body: send.body,
        vars: send.vars ?? {},
      })
    )
    outcome = {
      status: result.ok ? "SENT" : "FAILED",
      provider: "http",
      error: result.error,
      attempts,
    }
  } else {
    // console provider: simulate, log to server output only
    console.log(`[notify:${send.channel}] -> ${send.recipient ?? send.userId ?? "?"} :: ${send.subject ?? ""} ${send.body.slice(0, 80)}`)
    outcome = { status: "SIMULATED", provider: "console", attempts: 1 }
  }

  const delivery = await db.notificationDelivery.create({
    data: {
      schoolId: send.schoolId,
      userId: send.userId ?? null,
      channel: send.channel,
      provider: outcome.provider,
      recipient: send.recipient ?? null,
      templateCode: send.templateCode ?? null,
      subject: send.subject ?? null,
      body: send.body,
      status: outcome.status,
      error: outcome.error ?? null,
      attempts: outcome.attempts,
      sentAt: outcome.status === "FAILED" ? null : new Date(),
    },
  })

  return { ...outcome, deliveryId: delivery.id }
}

/** Create in-app notifications (the topbar bell feed). */
export async function sendInApp(params: {
  userIds: string[]
  title: string
  titleAr?: string | null
  body: string
  bodyAr?: string | null
  type?: string
  link?: string | null
}): Promise<number> {
  if (params.userIds.length === 0) return 0
  const created = await db.notification.createMany({
    data: params.userIds.map((userId) => ({
      userId,
      title: params.title,
      titleAr: params.titleAr ?? null,
      body: params.body,
      bodyAr: params.bodyAr ?? null,
      type: params.type ?? "INFO",
      link: params.link ?? null,
    })),
  })
  return created.count
}

export function isChannel(value: string): value is Channel {
  return (CHANNELS as string[]).includes(value)
}
