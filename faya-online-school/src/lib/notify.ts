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
    // U3: "resend" (EMAIL) and "meta" (WHATSAPP) are real providers next to
    // "console" and "http". The readiness of their environment variables is
    // checked when the provider is CHOSEN (integrations/channels PUT) — and
    // the sender refuses with a code when a key went away since.
    const KNOWN = ["console", "http", "resend", "meta"]
    if (!KNOWN.includes(merged[channel].provider)) {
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
 * U2: one message into the outbox. NOTHING sends here — the row is QUEUED
 * and the one sender sends it afterwards, with all the rules (retry, expiry,
 * dedupe, the pre-send gate) in one place. The dedupeKey is required: the
 * caller says what makes this message the same message.
 */
export async function sendChannelMessage(send: ChannelSend & { dedupeKey: string; kind?: "BROADCAST" | "REMINDER" | "TEST" | "ABSENCE" | "EMERGENCY"; sourceId?: string | null; payload?: Record<string, unknown> }): Promise<{ queued: true; status: "QUEUED" }> {
  const { enqueueOutbox, DuplicateOutboxError } = await import("@/lib/outbox")
  const row = {
    schoolId: send.schoolId,
    kind: send.kind ?? "BROADCAST",
    channel: send.channel,
    dedupeKey: send.dedupeKey,
    userId: send.userId ?? null,
    recipient: send.recipient ?? null,
    templateCode: send.templateCode ?? null,
    subject: send.subject ?? null,
    body: send.body,
    sourceId: send.sourceId ?? null,
    vars: send.vars,
    payload: send.payload,
  }
  try {
    await enqueueOutbox([row])
  } catch (e) {
    if (e instanceof DuplicateOutboxError) return { queued: true, status: "QUEUED" }
    throw e
  }
  return { queued: true, status: "QUEUED" }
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
