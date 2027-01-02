// U3 point 1: the real providers next to "console" and "http".
//   EMAIL gets "resend", WHATSAPP gets "meta". "http" stays for SMS.
// Keys come from environment variables ONLY — never saved in the database,
// never in an answer, a log, an error text or a test snapshot. The screen
// shows only "set" or "missing".
import type { Channel } from "@/lib/notify"

export type ProviderName = "console" | "http" | "resend" | "meta" | "web-push"

/** The environment variables each real provider needs. */
export const PROVIDER_ENV: Record<string, { channel: Channel; vars: { name: string; env: string }[] }> = {
  resend: {
    channel: "EMAIL",
    vars: [
      { name: "RESEND_API_KEY", env: "RESEND_API_KEY" },
      { name: "RESEND_WEBHOOK_SECRET", env: "RESEND_WEBHOOK_SECRET" },
    ],
  },
  meta: {
    channel: "WHATSAPP",
    vars: [
      { name: "WHATSAPP_TOKEN", env: "WHATSAPP_TOKEN" },
      { name: "WHATSAPP_PHONE_NUMBER_ID", env: "WHATSAPP_PHONE_NUMBER_ID" },
      { name: "WHATSAPP_APP_SECRET", env: "WHATSAPP_APP_SECRET" },
      { name: "WHATSAPP_VERIFY_TOKEN", env: "WHATSAPP_VERIFY_TOKEN" },
      { name: "WHATSAPP_API_VERSION", env: "WHATSAPP_API_VERSION" },
    ],
  },
}

/** A provider may be chosen only when its variables are set. The fixed
 *  address of a provider is in the code; another URL is accepted only when
 *  NODE_ENV is not "production". */
export function providerReady(name: ProviderName): { ready: boolean; missing: string[] } {
  const def = PROVIDER_ENV[name]
  if (!def) return { ready: true, missing: [] }
  const missing = def.vars.filter((v) => !(process.env[v.env] ?? "").trim()).map((v) => v.name)
  return { ready: missing.length === 0, missing }
}

/** The configured values for a provider (never the secrets — only presence). */
export function providerEnvValue(name: ProviderName, varName: string): string | undefined {
  const def = PROVIDER_ENV[name]
  const v = def?.vars.find((x) => x.name === varName)
  return v ? process.env[v.env] : undefined
}

/** The WhatsApp API version, defaulting to the current stable one. */
export function whatsappApiVersion(): string {
  return (process.env.WHATSAPP_API_VERSION ?? "").trim() || "v22.0"
}
